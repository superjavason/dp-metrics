// 指标计算引擎（SQL 语义层）
// 根据指标定义 + 查询请求动态生成 SQL 并执行。支持：
// - 原子/派生/衍生三类指标，派生可链式定义，衍生可嵌套（递归展开，环检测）
// - Flow/Stock 语义类型：流量累加 / 存量快照与月末均值
// - 时间窗口实体（MTD/QTD/YTD/近N天/滚动N月/自定义）
// - AND/OR 过滤条件逻辑树，含维度表关联引用（JOIN）
// - SQLite / PostgreSQL 双方言，参数化绑定，仅查询白名单

import { getDb } from './db';
import { evalFormula, extractIdentifiers } from './formula';
import { getAdapterById, timeBucketExpr, dateParam, type DataAdapter, type Dialect } from './adapters';
import { resolveWindow, yoyWindow, momWindow, addDays, addMonths, monthStart, quarterStart, yearStart, fmtDate } from './windows';
import type {
  Metric, Model, Dimension, TimeWindow, QueryRequest, QueryResult, QueryResultRow,
  FilterNode, FilterCondition, SemanticType,
} from './types';
import { isFilterGroup } from './types';

const AGG_SQL: Record<string, (f: string) => string> = {
  SUM: (f) => `SUM(${f})`,
  COUNT: (f) => `COUNT(${f})`,
  AVG: (f) => `AVG(${f})`,
  MAX: (f) => `MAX(${f})`,
  MIN: (f) => `MIN(${f})`,
  COUNT_DISTINCT: (f) => `COUNT(DISTINCT ${f})`,
};

const NATURAL_WINDOW: TimeWindow = { id: 0, code: 'NATURAL', name: '自然周期', wtype: 'NATURAL', n: null, custom_rule: null, description: '', builtin: 1, enabled: 1 };

// ---------- 元数据读取 ----------

export function rowToMetric(row: any): Metric {
  return {
    ...row,
    filter_tree: row.filter_tree ? JSON.parse(row.filter_tree) : null,
    dimension_codes: JSON.parse(row.dimension_codes || '[]'),
  };
}

export function getMetricByCode(code: string): Metric | null {
  const row = getDb().prepare('SELECT * FROM metrics WHERE code = ?').get(code);
  return row ? rowToMetric(row) : null;
}

export function getMetricById(id: number): Metric | null {
  const row = getDb().prepare('SELECT * FROM metrics WHERE id = ?').get(id);
  return row ? rowToMetric(row) : null;
}

export function getModel(id: number): Model {
  const row = getDb().prepare('SELECT * FROM models WHERE id = ? AND deleted = 0').get(id) as any;
  if (!row) throw new Error(`来源表不存在或已删除：${id}`);
  return { ...row, fields: JSON.parse(row.fields) };
}

export function getWindowById(id: number | null): TimeWindow {
  if (!id) return NATURAL_WINDOW;
  const row = getDb().prepare('SELECT * FROM time_windows WHERE id = ?').get(id) as TimeWindow | undefined;
  if (!row) throw new Error(`时间窗口不存在：${id}`);
  return row;
}

function getDimensions(): Dimension[] {
  return getDb().prepare('SELECT * FROM dimensions WHERE deleted = 0').all() as Dimension[];
}

function assertIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error(`非法标识符：${name}`);
  return name;
}

export function validateMeasureExpr(expr: string, allowedFields: string[]): void {
  const cleaned = expr.replace(/\b(SUM|COUNT|AVG|MAX|MIN|DISTINCT)\b/gi, ' ');
  const idents = cleaned.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
  for (const id of idents) {
    if (!allowedFields.includes(id)) throw new Error(`表达式引用了模型外字段：${id}`);
  }
  if (/[;'"`\\]/.test(expr)) throw new Error('表达式包含非法字符');
}

export function defaultEndDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return fmtDate(d);
}

// ---------- 执行计划 ----------

interface Plan {
  metric: Metric;
  base: Metric; // 链末端的原子指标
  model: Model;
  window: TimeWindow; // 查询指标自身的时间窗口
  filters: FilterNode[]; // 链上所有过滤树（AND 合并）
  semantic: SemanticType;
}

export function planFor(metric: Metric): Plan {
  if (metric.type === 'composite') throw new Error(`衍生指标不能直接生成计划：${metric.code}`);
  const filters: FilterNode[] = [];
  let cur = metric;
  const seen = new Set<number>();
  while (cur.type === 'derived') {
    if (seen.has(cur.id)) throw new Error(`派生指标存在循环引用：${cur.code}`);
    seen.add(cur.id);
    if (cur.filter_tree) filters.push(cur.filter_tree);
    const parent = getMetricById(cur.parent_metric_id!);
    if (!parent) throw new Error(`派生指标 ${cur.code} 引用的基础指标不存在`);
    if (parent.type === 'composite') throw new Error(`派生指标不能引用衍生指标：${cur.code}`);
    cur = parent;
  }
  const model = getModel(cur.model_id!);
  return {
    metric,
    base: cur,
    model,
    window: getWindowById(metric.type === 'derived' ? metric.time_window_id : null),
    filters,
    semantic: cur.semantic_type, // 派生自动继承原子指标语义类型（R：继承规则）
  };
}

function aggSql(base: Metric, factAlias: string): string {
  if (base.agg === 'EXPR') {
    // 表达式中的裸字段加上事实表别名前缀
    return base.measure_expr!.replace(/(?<![\w.])([a-zA-Z_][a-zA-Z0-9_]*)\b(?!\s*\()/g, (m, name) =>
      /^(SUM|COUNT|AVG|MAX|MIN|DISTINCT)$/i.test(name) ? name : `${factAlias}.${name}`
    );
  }
  const fn = AGG_SQL[base.agg!];
  if (!fn) throw new Error(`不支持的聚合方式：${base.agg}`);
  return fn(`${factAlias}.${assertIdent(base.measure_expr!)}`);
}

// ---------- 过滤树 → SQL ----------

interface JoinCtx {
  model: Model;
  dialect: Dialect;
  joins: Map<number, { alias: string; table: string; factKey: string; dimKey: string }>; // dimension_id → join
  dims: Dimension[];
}

// 解析维度字段列引用；需要 JOIN 维度表时注册 join
function dimColumn(ctx: JoinCtx, dim: Dimension): string {
  if (!dim.dim_model_id) return `f.${assertIdent(dim.field)}`;
  let join = ctx.joins.get(dim.id);
  if (!join) {
    const dimModel = getModel(dim.dim_model_id);
    if (dimModel.datasource_id !== ctx.model.datasource_id) throw new Error(`维度表 ${dimModel.name} 与来源表不在同一数据源，无法关联`);
    join = {
      alias: `j${ctx.joins.size + 1}`,
      table: assertIdent(dimModel.table_name),
      factKey: assertIdent(dim.fact_key || dim.field),
      dimKey: assertIdent(dim.dim_key || dim.field),
    };
    ctx.joins.set(dim.id, join);
  }
  return `${join.alias}.${assertIdent(dim.field)}`;
}

function conditionSql(ctx: JoinCtx, c: FilterCondition, params: any[]): string {
  let col: string;
  if (c.dimension_id) {
    const dim = ctx.dims.find((d) => d.id === c.dimension_id);
    if (!dim) throw new Error(`过滤条件引用的维度不存在：${c.dimension_id}`);
    col = dimColumn(ctx, dim);
  } else {
    col = `f.${assertIdent(c.field)}`;
  }
  const castVal = (v: string) => (/^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v);
  switch (c.operator) {
    case 'is_null':
      return `${col} IS NULL`;
    case 'is_not_null':
      return `${col} IS NOT NULL`;
    case 'in':
    case 'not_in': {
      const vals = String(c.value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
      if (vals.length === 0) throw new Error('IN 条件的值不能为空');
      params.push(...vals.map(castVal));
      return `${col} ${c.operator === 'in' ? 'IN' : 'NOT IN'} (${vals.map(() => '?').join(',')})`;
    }
    case '=':
    case '!=':
    case '>':
    case '<':
    case '>=':
    case '<=':
      params.push(castVal(String(c.value ?? '')));
      return `${col} ${c.operator} ?`;
    default:
      throw new Error(`不支持的过滤操作符：${(c as any).operator}`);
  }
}

export function filterTreeSql(ctx: JoinCtx, node: FilterNode, params: any[]): string {
  if (isFilterGroup(node)) {
    if (node.children.length === 0) return '1=1';
    const parts = node.children.map((ch) => filterTreeSql(ctx, ch, params));
    return `(${parts.join(` ${node.logic} `)})`;
  }
  return conditionSql(ctx, node, params);
}

// ---------- 单指标序列查询 ----------

interface SeriesRow {
  bucket: string | null;
  dims: Record<string, string>;
  value: number | null;
}

interface SeriesOpts {
  dimensions: string[];
  start: string;
  end: string;
  grain: string; // day/week/month/year/total
  filters: { dimension: string; values: string[] }[];
  snapshotMode?: boolean; // 存量型：取快照而非区间累加
}

async function querySeries(plan: Plan, opts: SeriesOpts, sqlLog: string[]): Promise<SeriesRow[]> {
  const dims = getDimensions();
  const adapter = getAdapterById(plan.model.datasource_id);
  const dialect = adapter.dialect;
  const table = assertIdent(plan.model.table_name);
  const tf = `f.${assertIdent(plan.model.time_field || 'order_date')}`;
  const ctx: JoinCtx = { model: plan.model, dialect, joins: new Map(), dims };

  const selects: string[] = [];
  const groups: string[] = [];
  const dimCols: { code: string; col: string }[] = [];
  for (const code of opts.dimensions) {
    const dim = dims.find((d) => d.code === code);
    if (!dim) throw new Error(`维度不存在：${code}`);
    const col = dimColumn(ctx, dim);
    selects.push(`${col} AS d_${code}`);
    groups.push(col);
    dimCols.push({ code, col });
  }

  let bucketExpr: string | null = null;
  if (opts.grain !== 'total') {
    bucketExpr = timeBucketExpr(dialect, tf, opts.grain);
    selects.push(`${bucketExpr} AS _bucket`);
    groups.push(bucketExpr);
  }
  selects.push(`${aggSql(plan.base, 'f')} AS _value`);

  const where: string[] = [];
  const params: any[] = [];
  const dp = dateParam(dialect);

  if (opts.snapshotMode) {
    if (opts.grain === 'total') {
      // 存量快照：取基准日（范围内最后一个有数据的日期）
      where.push(`${tf} = (SELECT MAX(${assertIdent(plan.model.time_field)}) FROM ${table} WHERE ${assertIdent(plan.model.time_field)} <= ${dp})`);
      params.push(opts.end);
    } else {
      // 存量趋势：每个时间桶取桶内最后快照日
      const innerBucket = timeBucketExpr(dialect, assertIdent(plan.model.time_field), opts.grain);
      where.push(
        `${tf} IN (SELECT MAX(${assertIdent(plan.model.time_field)}) FROM ${table} WHERE ${assertIdent(plan.model.time_field)} >= ${dp} AND ${assertIdent(plan.model.time_field)} <= ${dp} GROUP BY ${innerBucket})`
      );
      params.push(opts.start, opts.end);
    }
  } else {
    where.push(`${tf} >= ${dp}`, `${tf} <= ${dp}`);
    params.push(opts.start, opts.end);
  }

  // 链上过滤树（AND 合并）
  for (const tree of plan.filters) {
    where.push(filterTreeSql(ctx, tree, params));
  }

  // 查询请求级维度筛选
  for (const f of opts.filters) {
    const dim = dims.find((d) => d.code === f.dimension);
    if (!dim || f.values.length === 0) continue;
    const col = dimColumn(ctx, dim);
    where.push(`${col} IN (${f.values.map(() => '?').join(',')})`);
    params.push(...f.values);
  }

  const joinSql = Array.from(ctx.joins.values())
    .map((j) => ` LEFT JOIN ${j.table} ${j.alias} ON ${j.alias}.${j.dimKey} = f.${j.factKey}`)
    .join('');

  const sql = `SELECT ${selects.join(', ')} FROM ${table} f${joinSql} WHERE ${where.join(' AND ')}${
    groups.length ? ` GROUP BY ${groups.join(', ')}` : ''
  }${bucketExpr ? ` ORDER BY _bucket` : ''}`;
  sqlLog.push(sql);

  const rows = await adapter.query(sql, params);
  return rows.map((r: any) => {
    const dimsOut: Record<string, string> = {};
    for (const dc of dimCols) dimsOut[dc.code] = String(r[`d_${dc.code}`]);
    return {
      bucket: opts.grain === 'total' ? null : String(r._bucket),
      dims: dimsOut,
      value: r._value === null || r._value === undefined ? null : Number(r._value),
    };
  });
}

function groupKey(dims: Record<string, string>): string {
  return Object.keys(dims).sort().map((k) => `${k}=${dims[k]}`).join('|');
}

// ---------- 趋势模式的窗口变换（Flow） ----------

function quarterKey(bucket: string): string {
  const m = Number(bucket.slice(5, 7));
  return `${bucket.slice(0, 4)}-Q${Math.floor((m - 1) / 3) + 1}`;
}

function applyFlowWindowTransform(rows: SeriesRow[], w: TimeWindow, grain: string, trimStart: string): SeriesRow[] {
  if (w.wtype === 'NATURAL' || w.wtype === 'CUSTOM' || grain === 'total') return rows;

  const byGroup = new Map<string, SeriesRow[]>();
  for (const r of rows) {
    const k = groupKey(r.dims);
    if (!byGroup.has(k)) byGroup.set(k, []);
    byGroup.get(k)!.push(r);
  }

  const out: SeriesRow[] = [];
  for (const series of Array.from(byGroup.values())) {
    series.sort((a, b) => (a.bucket! < b.bucket! ? -1 : 1));

    if (w.wtype === 'LAST_N_DAYS' && grain === 'day') {
      const n = w.n || 30;
      const map = new Map(series.map((r) => [r.bucket!, r.value ?? 0]));
      const first = series[0].bucket!;
      const last = series[series.length - 1].bucket!;
      let cur = first;
      const full: { d: string; v: number }[] = [];
      while (cur <= last) {
        full.push({ d: cur, v: map.get(cur) ?? 0 });
        cur = addDays(cur, 1);
      }
      const dimsSample = series[0].dims;
      for (let i = 0; i < full.length; i++) {
        let sum = 0;
        for (let j = Math.max(0, i - n + 1); j <= i; j++) sum += full[j].v;
        if (full[i].d >= trimStart) out.push({ bucket: full[i].d, dims: dimsSample, value: sum });
      }
    } else if (w.wtype === 'ROLLING_N_MONTHS' && grain === 'month') {
      const n = w.n || 12;
      for (let i = 0; i < series.length; i++) {
        let sum = 0;
        for (let j = Math.max(0, i - n + 1); j <= i; j++) sum += series[j].value ?? 0;
        if (series[i].bucket! >= trimStart) out.push({ ...series[i], value: sum });
      }
    } else if (w.wtype === 'MTD' || w.wtype === 'QTD' || w.wtype === 'YTD') {
      const keyOf = (b: string) => (w.wtype === 'MTD' ? b.slice(0, 7) : w.wtype === 'YTD' ? b.slice(0, 4) : quarterKey(b));
      let curKey = '';
      let acc = 0;
      for (const r of series) {
        const k = keyOf(r.bucket!);
        if (k !== curKey) {
          curKey = k;
          acc = 0;
        }
        acc += r.value ?? 0;
        if (r.bucket! >= trimStart) out.push({ ...r, value: acc });
      }
    } else {
      for (const r of series) if (r.bucket! >= trimStart) out.push(r);
    }
  }
  return out;
}

// ---------- 指标计算（总量 / 趋势） ----------

// 总量（快照）模式：显式区间；派生窗口已在外层解析
async function computeMetricTotal(
  metric: Metric,
  range: { start: string; end: string },
  dimensions: string[],
  filters: SeriesOpts['filters'],
  sqlLog: string[],
  visited: Set<string> = new Set()
): Promise<SeriesRow[]> {
  if (metric.type === 'composite') {
    if (visited.has(metric.code)) throw new Error(`衍生指标存在循环引用：${metric.code}`);
    visited.add(metric.code);
    const codes = extractIdentifiers(metric.formula!);
    // 衍生指标时间窗口统一所有子指标（需求 2.2.1.5）
    const ownWin = getWindowById(metric.time_window_id);
    const memberRange = ownWin.wtype !== 'NATURAL' ? resolveWindow(ownWin, range.end)! : range;
    const memberSeries = new Map<string, Map<string, SeriesRow>>();
    const allKeys = new Map<string, Record<string, string>>();
    for (const code of codes) {
      const member = getMetricByCode(code);
      if (!member) throw new Error(`衍生指标 ${metric.code} 引用的指标不存在：${code}`);
      let series: SeriesRow[];
      if (member.type === 'composite') {
        series = await computeMetricTotal(member, memberRange, dimensions, filters, sqlLog, visited); // 嵌套递归展开
      } else {
        const plan = planFor(member);
        const win = ownWin.wtype !== 'NATURAL' ? memberRange : resolveWindow(plan.window, range.end) ?? memberRange;
        series = await runPlanTotal(plan, win, dimensions, filters, sqlLog);
      }
      const m = new Map<string, SeriesRow>();
      for (const r of series) {
        const k = groupKey(r.dims);
        m.set(k, r);
        if (!allKeys.has(k)) allKeys.set(k, r.dims);
      }
      memberSeries.set(code, m);
    }
    visited.delete(metric.code);
    const out: SeriesRow[] = [];
    for (const [k, dims] of Array.from(allKeys.entries())) {
      const vars: Record<string, number | null> = {};
      for (const code of codes) vars[code] = memberSeries.get(code)!.get(k)?.value ?? null;
      out.push({ bucket: null, dims, value: evalFormula(metric.formula!, vars) });
    }
    return out;
  }

  const plan = planFor(metric);
  return runPlanTotal(plan, range, dimensions, filters, sqlLog);
}

async function runPlanTotal(
  plan: Plan,
  range: { start: string; end: string },
  dimensions: string[],
  filters: SeriesOpts['filters'],
  sqlLog: string[]
): Promise<SeriesRow[]> {
  // 手动调整的查询逻辑优先（F2.1.3；仅限无维度总量场景）
  if (plan.metric.manual_adjusted && plan.metric.custom_sql && dimensions.length === 0) {
    const adapter = getAdapterById(plan.model.datasource_id);
    const sql = plan.metric.custom_sql.replace(/\{\{start\}\}/g, '?').replace(/\{\{end\}\}/g, '?');
    const params: any[] = [];
    let i = 0;
    plan.metric.custom_sql.replace(/\{\{(start|end)\}\}/g, (m, p) => {
      params[i++] = p === 'start' ? range.start : range.end;
      return m;
    });
    sqlLog.push(sql);
    const rows = await adapter.query(sql, params);
    const first = rows[0];
    const v = first ? Number(Object.values(first)[0]) : null;
    return [{ bucket: null, dims: {}, value: v === null || Number.isNaN(v) ? null : v }];
  }

  if (plan.semantic === 'stock') {
    if (plan.window.wtype === 'ROLLING_N_MONTHS') {
      // 存量 + 滚动窗口：各月末快照求平均（需求 2.2.1.2）
      const monthly = await querySeries(plan, { dimensions, start: range.start, end: range.end, grain: 'month', filters, snapshotMode: true }, sqlLog);
      const byGroup = new Map<string, { dims: Record<string, string>; vals: number[] }>();
      for (const r of monthly) {
        const k = groupKey(r.dims);
        if (!byGroup.has(k)) byGroup.set(k, { dims: r.dims, vals: [] });
        if (r.value !== null) byGroup.get(k)!.vals.push(r.value);
      }
      return Array.from(byGroup.values()).map((g) => ({
        bucket: null,
        dims: g.dims,
        value: g.vals.length ? g.vals.reduce((a, b) => a + b, 0) / g.vals.length : null,
      }));
    }
    // 存量：取基准日快照
    return querySeries(plan, { dimensions, start: range.start, end: range.end, grain: 'total', filters, snapshotMode: true }, sqlLog);
  }

  return querySeries(plan, { dimensions, start: range.start, end: range.end, grain: 'total', filters }, sqlLog);
}

// 趋势模式
async function computeMetricSeries(
  metric: Metric,
  opts: { dimensions: string[]; start: string; end: string; grain: string; filters: SeriesOpts['filters'] },
  sqlLog: string[],
  visited: Set<string> = new Set()
): Promise<SeriesRow[]> {
  if (metric.type === 'composite') {
    if (visited.has(metric.code)) throw new Error(`衍生指标存在循环引用：${metric.code}`);
    visited.add(metric.code);
    const codes = extractIdentifiers(metric.formula!);
    const memberSeries = new Map<string, Map<string, SeriesRow>>();
    const allKeys = new Map<string, { bucket: string | null; dims: Record<string, string> }>();
    for (const code of codes) {
      const member = getMetricByCode(code);
      if (!member) throw new Error(`衍生指标 ${metric.code} 引用的指标不存在：${code}`);
      const series = await computeMetricSeries(member, opts, sqlLog, visited);
      const m = new Map<string, SeriesRow>();
      for (const r of series) {
        const k = `${r.bucket ?? ''}::${groupKey(r.dims)}`;
        m.set(k, r);
        if (!allKeys.has(k)) allKeys.set(k, { bucket: r.bucket, dims: r.dims });
      }
      memberSeries.set(code, m);
    }
    visited.delete(metric.code);
    const out: SeriesRow[] = [];
    for (const [k, meta] of Array.from(allKeys.entries())) {
      const vars: Record<string, number | null> = {};
      for (const code of codes) vars[code] = memberSeries.get(code)!.get(k)?.value ?? null;
      out.push({ bucket: meta.bucket, dims: meta.dims, value: evalFormula(metric.formula!, vars) });
    }
    return out;
  }

  const plan = planFor(metric);

  if (plan.semantic === 'stock') {
    // 存量趋势：每桶取末次快照
    return querySeries(plan, { ...opts, snapshotMode: true }, sqlLog);
  }

  // Flow：窗口变换需要向前扩展查询范围
  const w = plan.window;
  let queryStart = opts.start;
  if (w.wtype === 'LAST_N_DAYS' && opts.grain === 'day') queryStart = addDays(opts.start, -((w.n || 30) - 1));
  else if (w.wtype === 'ROLLING_N_MONTHS' && opts.grain === 'month') queryStart = addMonths(monthStart(opts.start), -((w.n || 12) - 1));
  else if (w.wtype === 'YTD') queryStart = yearStart(opts.start);
  else if (w.wtype === 'QTD') queryStart = quarterStart(opts.start);
  else if (w.wtype === 'MTD' && opts.grain === 'day') queryStart = monthStart(opts.start);

  const raw = await querySeries(plan, { ...opts, start: queryStart }, sqlLog);
  const bucketStart =
    opts.grain === 'day' ? opts.start
      : opts.grain === 'month' ? opts.start.slice(0, 7)
        : opts.grain === 'year' ? opts.start.slice(0, 4)
          : '';
  return applyFlowWindowTransform(raw, w, opts.grain, bucketStart);
}

// ---------- 主查询入口 ----------

export async function queryMetrics(req: QueryRequest): Promise<QueryResult> {
  const codes = req.codes || [];
  if (codes.length === 0) throw new Error('请至少选择一个指标');
  const metrics = codes.map((c) => {
    const m = getMetricByCode(c);
    if (!m) throw new Error(`指标不存在：${c}`);
    return m;
  });

  const end = req.endDate || defaultEndDate();
  const start = req.startDate || addDays(end, -29);
  const grain = req.grain || 'day';
  const dimensions = req.dimensions || [];
  const filters = req.filters || [];
  const sqlLog: string[] = [];
  const dimDefs = getDimensions();

  const rowMap = new Map<string, QueryResultRow>();

  for (const metric of metrics) {
    let series: SeriesRow[];
    if (grain === 'total') {
      const range = metricTotalRange(metric, start, end);
      series = await computeMetricTotal(metric, range, dimensions, filters, sqlLog);
    } else {
      series = await computeMetricSeries(metric, { dimensions, start, end, grain, filters }, sqlLog);
    }
    for (const r of series) {
      const k = `${r.bucket ?? ''}::${groupKey(r.dims)}`;
      if (!rowMap.has(k)) {
        const row: QueryResultRow = {};
        if (r.bucket !== null) row._time = r.bucket;
        for (const [dc, dv] of Object.entries(r.dims)) row[dc] = dv;
        rowMap.set(k, row);
      }
      rowMap.get(k)![metric.code] = r.value === null ? null : round(r.value, metric.decimals ?? 2);
    }
  }

  // 同比/环比（仅总量模式）
  if (grain === 'total' && req.compare) {
    for (const metric of metrics) {
      const range = metricTotalRange(metric, start, end);
      const prevRange = req.compare === 'yoy' ? yoyWindow(range) : momWindow(range);
      const prevSeries = await computeMetricTotal(metric, prevRange, dimensions, filters, sqlLog);
      for (const r of prevSeries) {
        const row = rowMap.get(`::${groupKey(r.dims)}`);
        if (row) {
          row[`${metric.code}__prev`] = r.value === null ? null : round(r.value, metric.decimals ?? 2);
          const curVal = row[metric.code];
          if (typeof curVal === 'number' && typeof r.value === 'number' && r.value !== 0) {
            row[`${metric.code}__rate`] = round(((curVal - r.value) / Math.abs(r.value)) * 100, 2);
          }
        }
      }
    }
  }

  const columns: QueryResult['columns'] = [];
  if (grain !== 'total') columns.push({ key: '_time', title: '时间', isMetric: false });
  for (const dc of dimensions) {
    const dim = dimDefs.find((d) => d.code === dc);
    columns.push({ key: dc, title: dim?.name || dc, isMetric: false });
  }
  for (const m of metrics) {
    columns.push({ key: m.code, title: m.name + (m.unit ? `(${m.unit})` : ''), isMetric: true });
  }

  let rows = Array.from(rowMap.values());
  rows.sort((a, b) => {
    const ta = String(a._time ?? '');
    const tb = String(b._time ?? '');
    if (ta !== tb) return ta < tb ? -1 : 1;
    for (const dc of dimensions) {
      const va = String(a[dc] ?? '');
      const vb = String(b[dc] ?? '');
      if (va !== vb) return va < vb ? -1 : 1;
    }
    return 0;
  });
  if (req.limit && req.limit > 0) {
    if (grain === 'total' && metrics.length > 0) {
      rows.sort((a, b) => (Number(b[metrics[0].code]) || 0) - (Number(a[metrics[0].code]) || 0));
    }
    rows = rows.slice(0, req.limit);
  }

  return { columns, rows, sql: sqlLog };
}

// 指标在总量模式下的实际统计区间（窗口优先，NATURAL 跟随请求范围）
export function metricTotalRange(metric: Metric, start: string, end: string): { start: string; end: string } {
  if (metric.type === 'composite') {
    const win = getWindowById(metric.time_window_id);
    return resolveWindow(win, end) ?? { start, end };
  }
  if (metric.type === 'atomic') return { start, end };
  const plan = planFor(metric);
  return resolveWindow(plan.window, end) ?? { start, end };
}

// ---------- 快照（市场卡片/看板/预警） ----------

export async function metricSnapshot(code: string): Promise<{ value: number | null; yoy: number | null; mom: number | null; window: { start: string; end: string } }> {
  const metric = getMetricByCode(code);
  if (!metric) throw new Error(`指标不存在：${code}`);
  const end = defaultEndDate();
  const defaultRange = { start: addDays(end, -29), end };
  const range = metricTotalRange(metric, defaultRange.start, defaultRange.end);
  const sqlLog: string[] = [];

  const cur = await computeMetricTotal(metric, range, [], [], sqlLog);
  const prevY = await computeMetricTotal(metric, yoyWindow(range), [], [], sqlLog);
  const prevM = await computeMetricTotal(metric, momWindow(range), [], [], sqlLog);

  const val = cur[0]?.value ?? null;
  const rate = (c: number | null, p: number | null | undefined) =>
    c !== null && p !== null && p !== undefined && p !== 0 ? round(((c - p) / Math.abs(p)) * 100, 2) : null;
  return {
    value: val === null ? null : round(val, metric.decimals ?? 2),
    yoy: rate(val, prevY[0]?.value),
    mom: rate(val, prevM[0]?.value),
    window: range,
  };
}

// ---------- SQL 预览（F2.1.2） ----------

export async function previewMetricSql(code: string): Promise<{ sql: string[]; sample: SeriesRow[] }> {
  const metric = getMetricByCode(code);
  if (!metric) throw new Error(`指标不存在：${code}`);
  const end = defaultEndDate();
  const range = metricTotalRange(metric, addDays(end, -29), end);
  const sqlLog: string[] = [];
  const sample = await computeMetricTotal(metric, range, [], [], sqlLog);
  return { sql: sqlLog, sample: sample.slice(0, 100) };
}

export { runPlanTotal, computeMetricTotal };

function round(v: number, decimals: number): number {
  const p = Math.pow(10, decimals);
  return Math.round(v * p) / p;
}
