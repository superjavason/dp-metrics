// 指标实例生成（需求 2.2.2）
// 选定基准月份，计算 MTD/QTD/YTD 三个周期的实例值并落库（同月覆盖）。
// 衍生指标在查询层完成计算（标量子查询 + 公式内联，除零返回0，R2.2.4/R2.2.5），
// 嵌套衍生递归展开；跨数据源成员自动降级为应用层计算。

import { getDb } from './db';
import { getMetricByCode, getMetricById, planFor, computeMetricTotal, rowToMetric, filterTreeSql } from './engine';
import { getAdapterById, dateParam, type Dialect } from './adapters';
import { extractIdentifiers, toSqlExpr, evalFormula } from './formula';
import { monthEnd, monthStart, quarterStart, yearStart } from './windows';
import type { Metric, MetricInstance } from './types';

type PeriodRanges = { mtd: { start: string; end: string }; qtd: { start: string; end: string }; ytd: { start: string; end: string } };

export function instanceRanges(baseMonth: string): PeriodRanges {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(baseMonth)) throw new Error(`基准月份格式错误：${baseMonth}（应为 YYYY-MM）`);
  const end = monthEnd(baseMonth); // R2.2.1 基准日期为基准月最后一天
  return {
    mtd: { start: monthStart(end), end },
    qtd: { start: quarterStart(end), end },
    ytd: { start: yearStart(end), end },
  };
}

// ---------- 衍生指标：查询层展开 ----------

// 递归展开嵌套衍生指标，得到仅含原子/派生叶子的公式
function expandFormula(metric: Metric, visited: Set<string> = new Set()): string {
  if (visited.has(metric.code)) throw new Error(`衍生指标存在循环引用：${metric.code}`);
  visited.add(metric.code);
  let formula = metric.formula!;
  for (const code of extractIdentifiers(formula)) {
    const member = getMetricByCode(code);
    if (!member) throw new Error(`公式引用的指标不存在：${code}`);
    if (member.type === 'composite') {
      const inner = expandFormula(member, visited);
      formula = formula.replace(new RegExp(`\\b${code}\\b`, 'g'), `(${inner})`);
    }
  }
  visited.delete(metric.code);
  return formula;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dateLit(dialect: Dialect, d: string): string {
  if (!DATE_RE.test(d)) throw new Error(`非法日期：${d}`);
  return dialect === 'postgres' ? `'${d}'::date` : `'${d}'`;
}

function escLit(v: string | number): string {
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

// 为叶子指标（原子/派生）构建标量子查询（无维度，含过滤树与语义类型处理）
function buildScalarSubquery(leaf: Metric, range: { start: string; end: string }, dialect: Dialect): string {
  const plan = planFor(leaf);
  const table = plan.model.table_name;
  const tfName = plan.model.time_field;
  const tf = `f.${tfName}`;

  const ctx = { model: plan.model, dialect, joins: new Map<number, any>(), dims: getDb().prepare('SELECT * FROM dimensions WHERE deleted = 0').all() as any[] };
  const where: string[] = [];

  if (plan.semantic === 'stock') {
    where.push(`${tf} = (SELECT MAX(${tfName}) FROM ${table} WHERE ${tfName} <= ${dateLit(dialect, range.end)})`);
  } else {
    where.push(`${tf} >= ${dateLit(dialect, range.start)}`, `${tf} <= ${dateLit(dialect, range.end)}`);
  }

  // 过滤树：参数以字面量内联（值来自平台元数据，转义处理）
  for (const tree of plan.filters) {
    const params: any[] = [];
    let sql = filterTreeSql(ctx as any, tree, params);
    for (const p of params) sql = sql.replace('?', escLit(p));
    where.push(sql);
  }

  const joinSql = Array.from(ctx.joins.values() as Iterable<any>)
    .map((j) => ` LEFT JOIN ${j.table} ${j.alias} ON ${j.alias}.${j.dimKey} = f.${j.factKey}`)
    .join('');

  const agg =
    plan.base.agg === 'EXPR'
      ? plan.base.measure_expr!.replace(/(?<![\w.])([a-zA-Z_][a-zA-Z0-9_]*)\b(?!\s*\()/g, (m, name) =>
          /^(SUM|COUNT|AVG|MAX|MIN|DISTINCT)$/i.test(name) ? name : `f.${name}`
        )
      : plan.base.agg === 'COUNT_DISTINCT'
        ? `COUNT(DISTINCT f.${plan.base.measure_expr})`
        : `${plan.base.agg}(f.${plan.base.measure_expr})`;

  return `SELECT ${agg} FROM ${table} f${joinSql} WHERE ${where.join(' AND ')}`;
}

// 衍生指标单条 SQL：三个周期一次查询（查询层 JOIN/子查询，公式在 SQL 中计算）
async function computeCompositeInstance(metric: Metric, ranges: PeriodRanges): Promise<{ mtd: number | null; qtd: number | null; ytd: number | null; sql?: string }> {
  const expanded = expandFormula(metric);
  const leaves = extractIdentifiers(expanded).map((code) => {
    const m = getMetricByCode(code);
    if (!m) throw new Error(`指标不存在：${code}`);
    return m;
  });

  // 所有叶子须在同一数据源才能单次查询；否则降级为应用层计算
  const dsIds = new Set(leaves.map((l) => planFor(l).model.datasource_id));
  if (dsIds.size > 1) {
    const out: any = {};
    for (const period of ['mtd', 'qtd', 'ytd'] as const) {
      const vars: Record<string, number | null> = {};
      for (const leaf of leaves) {
        const rows = await computeMetricTotal(leaf, ranges[period], [], [], []);
        vars[leaf.code] = rows[0]?.value ?? null;
      }
      out[period] = evalFormula(expanded, vars);
    }
    return out;
  }

  const dsId = dsIds.values().next().value as number;
  const adapter = getAdapterById(dsId);
  const exprs = (['mtd', 'qtd', 'ytd'] as const).map((period) => {
    const memberSql: Record<string, string> = {};
    for (const leaf of leaves) memberSql[leaf.code] = buildScalarSubquery(leaf, ranges[period], adapter.dialect);
    return `${toSqlExpr(expanded, memberSql)} AS ${period}`;
  });
  const sql = `SELECT ${exprs.join(', ')}`;
  const rows = await adapter.query(sql, []);
  const r = rows[0] || {};
  const num = (v: any) => (v === null || v === undefined ? null : Number(v));
  return { mtd: num(r.mtd), qtd: num(r.qtd), ytd: num(r.ytd), sql };
}

// ---------- 实例生成入口 ----------

export async function generateInstance(metricId: number, baseMonth: string): Promise<MetricInstance> {
  const metric = getMetricById(metricId);
  if (!metric) throw new Error(`指标不存在：${metricId}`);
  const ranges = instanceRanges(baseMonth);

  let mtd: number | null, qtd: number | null, ytd: number | null;
  if (metric.type === 'composite') {
    ({ mtd, qtd, ytd } = await computeCompositeInstance(metric, ranges));
  } else {
    const plan = planFor(metric);
    if (plan.semantic === 'stock') {
      // 存量型：三个周期均取基准月末快照（需求 2.2.2 表格）
      const rows = await computeMetricTotal(metric, ranges.mtd, [], [], []);
      mtd = qtd = ytd = rows[0]?.value ?? null;
    } else {
      const [a, b, c] = await Promise.all([
        computeMetricTotal(metric, ranges.mtd, [], [], []),
        computeMetricTotal(metric, ranges.qtd, [], [], []),
        computeMetricTotal(metric, ranges.ytd, [], [], []),
      ]);
      mtd = a[0]?.value ?? null;
      qtd = b[0]?.value ?? null;
      ytd = c[0]?.value ?? null;
    }
  }

  const roundN = (v: number | null) => (v === null ? null : Math.round(v * Math.pow(10, metric.decimals ?? 2)) / Math.pow(10, metric.decimals ?? 2));
  const now = new Date().toISOString();
  // R2.2.2 同月覆盖
  getDb()
    .prepare(
      `INSERT INTO metric_instances (metric_id, base_month, mtd, qtd, ytd, computed_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(metric_id, base_month) DO UPDATE SET mtd = excluded.mtd, qtd = excluded.qtd, ytd = excluded.ytd, computed_at = excluded.computed_at`
    )
    .run(metric.id, baseMonth, roundN(mtd), roundN(qtd), roundN(ytd), now);

  return getDb().prepare('SELECT * FROM metric_instances WHERE metric_id = ? AND base_month = ?').get(metric.id, baseMonth) as MetricInstance;
}

export async function generateInstances(metricIds: number[], baseMonth: string): Promise<{ success: MetricInstance[]; errors: { metric_id: number; message: string }[] }> {
  const success: MetricInstance[] = [];
  const errors: { metric_id: number; message: string }[] = [];
  for (const id of metricIds) {
    try {
      success.push(await generateInstance(id, baseMonth));
    } catch (e) {
      errors.push({ metric_id: id, message: (e as Error).message });
    }
  }
  return { success, errors };
}

export function getInstance(metricId: number, baseMonth: string): MetricInstance | null {
  return (getDb().prepare('SELECT * FROM metric_instances WHERE metric_id = ? AND base_month = ?').get(metricId, baseMonth) as MetricInstance) || null;
}

export function listInstances(filter: { metric_id?: number; base_month?: string }): any[] {
  const conds: string[] = [];
  const params: any[] = [];
  if (filter.metric_id) {
    conds.push('i.metric_id = ?');
    params.push(filter.metric_id);
  }
  if (filter.base_month) {
    conds.push('i.base_month = ?');
    params.push(filter.base_month);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  return getDb()
    .prepare(
      `SELECT i.*, m.code AS metric_code, m.name AS metric_name, m.unit, m.type AS metric_type, m.semantic_type
       FROM metric_instances i JOIN metrics m ON m.id = i.metric_id ${where} ORDER BY i.base_month DESC, i.metric_id`
    )
    .all(...params);
}
