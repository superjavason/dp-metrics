// 指标计算引擎（SQL 语义层）
// 根据指标定义 + 查询请求动态生成 SQL 并执行，支持原子/派生/复合指标、
// 多维分组、日/周/月/年粒度、统计周期（滚动/累计）、同比环比。

import { getDb } from './db';
import { evalFormula, extractIdentifiers } from './formula';
import type { Metric, Model, Dimension, Qualifier, QueryRequest, QueryResult, QueryResultRow, TimePeriod } from './types';

const AGG_SQL: Record<string, (f: string) => string> = {
  SUM: (f) => `SUM(${f})`,
  COUNT: (f) => `COUNT(${f})`,
  AVG: (f) => `AVG(${f})`,
  MAX: (f) => `MAX(${f})`,
  MIN: (f) => `MIN(${f})`,
  COUNT_DISTINCT: (f) => `COUNT(DISTINCT ${f})`,
};

export function rowToMetric(row: any): Metric {
  return {
    ...row,
    qualifier_ids: JSON.parse(row.qualifier_ids || '[]'),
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

function getModel(id: number): Model {
  const row = getDb().prepare('SELECT * FROM models WHERE id = ?').get(id) as any;
  if (!row) throw new Error(`模型不存在：${id}`);
  return { ...row, fields: JSON.parse(row.fields) };
}

function getDimensions(): Dimension[] {
  return getDb().prepare('SELECT * FROM dimensions').all() as Dimension[];
}

function getQualifiers(ids: number[]): Qualifier[] {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  return getDb().prepare(`SELECT * FROM qualifiers WHERE id IN (${placeholders})`).all(...ids) as Qualifier[];
}

// 校验字段/表名是否为合法标识符（防注入：所有拼入 SQL 的名称必须通过）
function assertIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error(`非法标识符：${name}`);
  return name;
}

// 校验原子指标聚合表达式（EXPR 类型），只允许白名单 token
export function validateMeasureExpr(expr: string, allowedFields: string[]): void {
  const cleaned = expr.replace(/\b(SUM|COUNT|AVG|MAX|MIN|DISTINCT)\b/gi, ' ');
  const idents = cleaned.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
  for (const id of idents) {
    if (!allowedFields.includes(id)) throw new Error(`表达式引用了模型外字段：${id}`);
  }
  if (/[;'"`\\]/.test(expr)) throw new Error('表达式包含非法字符');
}

function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return fmtDate(d);
}

function shiftYear(dateStr: string, years: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setFullYear(d.getFullYear() + years);
  return fmtDate(d);
}

export function defaultEndDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1); // 数据截至昨日
  return fmtDate(d);
}

// 根据统计周期计算快照窗口 [start, end]
export function periodWindow(period: TimePeriod, end: string): { start: string; end: string } {
  switch (period) {
    case 'last7d':
      return { start: addDays(end, -6), end };
    case 'last30d':
      return { start: addDays(end, -29), end };
    case 'mtd':
      return { start: end.slice(0, 8) + '01', end };
    case 'ytd':
      return { start: end.slice(0, 5) + '01-01', end };
    default:
      return { start: addDays(end, -29), end };
  }
}

interface Plan {
  metric: Metric;
  base: Metric; // 原子指标
  model: Model;
  qualifiers: Qualifier[];
  period: TimePeriod;
}

// 将指标解析为执行计划（派生指标继承原子指标定义并叠加限定与周期）
function planFor(metric: Metric): Plan {
  if (metric.type === 'atomic') {
    return { metric, base: metric, model: getModel(metric.model_id!), qualifiers: [], period: metric.time_period || 'natural' };
  }
  if (metric.type === 'derived') {
    const base = getMetricById(metric.parent_metric_id!);
    if (!base || base.type !== 'atomic') throw new Error(`派生指标 ${metric.code} 引用的原子指标不存在`);
    return {
      metric,
      base,
      model: getModel(base.model_id!),
      qualifiers: getQualifiers(metric.qualifier_ids),
      period: metric.time_period || 'natural',
    };
  }
  throw new Error(`复合指标不能直接生成计划：${metric.code}`);
}

function aggSql(base: Metric): string {
  if (base.agg === 'EXPR') return base.measure_expr!;
  const fn = AGG_SQL[base.agg!];
  if (!fn) throw new Error(`不支持的聚合方式：${base.agg}`);
  return fn(assertIdent(base.measure_expr!));
}

function timeBucketSql(timeField: string, grain: string): string {
  const f = assertIdent(timeField);
  switch (grain) {
    case 'day':
      return f;
    case 'week':
      return `strftime('%Y-W%W', ${f})`;
    case 'month':
      return `substr(${f}, 1, 7)`;
    case 'year':
      return `substr(${f}, 1, 4)`;
    default:
      throw new Error(`不支持的时间粒度：${grain}`);
  }
}

interface SeriesRow {
  bucket: string | null;
  dims: Record<string, string>;
  value: number | null;
}

// 查询单个（原子/派生）指标的序列
function querySeries(
  plan: Plan,
  opts: {
    dimensions: string[];
    start: string;
    end: string;
    grain: string; // day/week/month/year/total
    filters: { dimension: string; values: string[] }[];
  },
  sqlLog: string[]
): SeriesRow[] {
  const db = getDb();
  const dimDefs = getDimensions();
  const table = assertIdent(plan.model.table_name);
  const timeField = plan.model.fields.find((f) => f.ftype === 'time');
  if (!timeField) throw new Error(`模型 ${plan.model.name} 缺少时间字段`);
  const tf = assertIdent(timeField.name);

  const selects: string[] = [];
  const groups: string[] = [];
  const dimFields: { code: string; field: string }[] = [];
  for (const code of opts.dimensions) {
    const dim = dimDefs.find((d) => d.code === code);
    if (!dim) throw new Error(`维度不存在：${code}`);
    const field = assertIdent(dim.field);
    selects.push(`${field} AS d_${code}`);
    groups.push(field);
    dimFields.push({ code, field });
  }

  let bucketExpr: string | null = null;
  if (opts.grain !== 'total') {
    bucketExpr = timeBucketSql(tf, opts.grain);
    selects.push(`${bucketExpr} AS _bucket`);
    groups.push(bucketExpr);
  }
  selects.push(`${aggSql(plan.base)} AS _value`);

  const where: string[] = [`${tf} >= ?`, `${tf} <= ?`];
  const params: any[] = [opts.start, opts.end];

  for (const q of plan.qualifiers) {
    const field = assertIdent(q.field);
    if (q.operator === 'in') {
      const vals = q.value.split(',').map((v) => v.trim());
      where.push(`${field} IN (${vals.map(() => '?').join(',')})`);
      params.push(...vals);
    } else if (q.operator === '!=') {
      where.push(`${field} != ?`);
      params.push(q.value);
    } else {
      where.push(`${field} = ?`);
      params.push(q.value);
    }
  }

  for (const f of opts.filters) {
    const dim = dimDefs.find((d) => d.code === f.dimension);
    if (!dim || f.values.length === 0) continue;
    const field = assertIdent(dim.field);
    where.push(`${field} IN (${f.values.map(() => '?').join(',')})`);
    params.push(...f.values);
  }

  const sql = `SELECT ${selects.join(', ')} FROM ${table} WHERE ${where.join(' AND ')}${
    groups.length ? ` GROUP BY ${groups.join(', ')}` : ''
  }${bucketExpr ? ` ORDER BY _bucket` : ''}`;
  sqlLog.push(sql);

  const rows = db.prepare(sql).all(...params) as any[];
  return rows.map((r) => {
    const dims: Record<string, string> = {};
    for (const df of dimFields) dims[df.code] = String(r[`d_${df.code}`]);
    return { bucket: opts.grain === 'total' ? null : String(r._bucket), dims, value: r._value === null ? null : Number(r._value) };
  });
}

function groupKey(dims: Record<string, string>): string {
  return Object.keys(dims)
    .sort()
    .map((k) => `${k}=${dims[k]}`)
    .join('|');
}

// 趋势模式下应用统计周期变换：滚动求和(lastNd, 仅日粒度) / 年月累计(ytd/mtd)
function applyPeriodTransform(rows: SeriesRow[], period: TimePeriod, grain: string, trimStart: string): SeriesRow[] {
  if (period === 'natural' || grain === 'total') return rows;

  const byGroup = new Map<string, SeriesRow[]>();
  for (const r of rows) {
    const k = groupKey(r.dims);
    if (!byGroup.has(k)) byGroup.set(k, []);
    byGroup.get(k)!.push(r);
  }

  const out: SeriesRow[] = [];
  for (const series of Array.from(byGroup.values())) {
    series.sort((a, b) => (a.bucket! < b.bucket! ? -1 : 1));
    if ((period === 'last7d' || period === 'last30d') && grain === 'day') {
      const n = period === 'last7d' ? 7 : 30;
      // 按日期补齐后做滚动求和
      const map = new Map(series.map((r) => [r.bucket!, r.value ?? 0]));
      const dates = series.map((r) => r.bucket!);
      const first = dates[0];
      const last = dates[dates.length - 1];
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
    } else if (period === 'ytd' || period === 'mtd') {
      const prefixLen = period === 'ytd' ? 4 : 7; // 年 / 年-月
      let curPrefix = '';
      let acc = 0;
      for (const r of series) {
        const p = r.bucket!.slice(0, prefixLen);
        if (p !== curPrefix) {
          curPrefix = p;
          acc = 0;
        }
        acc += r.value ?? 0;
        if (r.bucket! >= trimStart) out.push({ ...r, value: acc });
      }
    } else {
      // lastNd 在非日粒度下退化为自然周期
      for (const r of series) if (r.bucket! >= trimStart) out.push(r);
    }
  }
  return out;
}

// 计算一个指标的（含复合展开）序列
function computeMetricSeries(
  metric: Metric,
  opts: { dimensions: string[]; start: string; end: string; grain: string; filters: { dimension: string; values: string[] }[] },
  sqlLog: string[]
): SeriesRow[] {
  if (metric.type === 'composite') {
    const codes = extractIdentifiers(metric.formula!);
    const memberSeries = new Map<string, Map<string, SeriesRow>>();
    const allKeys = new Map<string, { bucket: string | null; dims: Record<string, string> }>();
    for (const code of codes) {
      const member = getMetricByCode(code);
      if (!member) throw new Error(`复合指标 ${metric.code} 引用的指标不存在：${code}`);
      if (member.type === 'composite') throw new Error(`复合指标不允许嵌套复合指标：${code}`);
      const series = computeMetricSeries(member, opts, sqlLog);
      const m = new Map<string, SeriesRow>();
      for (const r of series) {
        const k = `${r.bucket ?? ''}::${groupKey(r.dims)}`;
        m.set(k, r);
        if (!allKeys.has(k)) allKeys.set(k, { bucket: r.bucket, dims: r.dims });
      }
      memberSeries.set(code, m);
    }
    const out: SeriesRow[] = [];
    for (const [k, meta] of Array.from(allKeys.entries())) {
      const vars: Record<string, number | null> = {};
      for (const code of codes) {
        const r = memberSeries.get(code)!.get(k);
        vars[code] = r ? r.value : null;
      }
      out.push({ bucket: meta.bucket, dims: meta.dims, value: evalFormula(metric.formula!, vars) });
    }
    return out;
  }

  const plan = planFor(metric);
  const period = plan.period;

  if (opts.grain === 'total') {
    // 快照：派生指标使用自身统计周期窗口
    const win = period === 'natural' ? { start: opts.start, end: opts.end } : periodWindow(period, opts.end);
    return querySeries(plan, { ...opts, start: win.start, end: win.end }, sqlLog);
  }

  // 趋势：lastNd/累计 需要向前扩展查询窗口
  let queryStart = opts.start;
  if ((period === 'last7d' || period === 'last30d') && opts.grain === 'day') {
    queryStart = addDays(opts.start, period === 'last7d' ? -6 : -29);
  } else if (period === 'ytd') {
    queryStart = opts.start.slice(0, 5) + '01-01';
  } else if (period === 'mtd' && opts.grain === 'day') {
    queryStart = opts.start.slice(0, 8) + '01';
  }
  const raw = querySeries(plan, { ...opts, start: queryStart }, sqlLog);
  const bucketStart =
    opts.grain === 'day'
      ? opts.start
      : opts.grain === 'month'
        ? opts.start.slice(0, 7)
        : opts.grain === 'year'
          ? opts.start.slice(0, 4)
          : ''; // week 不裁剪
  return applyPeriodTransform(raw, period, opts.grain, bucketStart);
}

// 主查询入口
export function queryMetrics(req: QueryRequest): QueryResult {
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

  // 合并各指标序列到统一行
  const rowMap = new Map<string, QueryResultRow>();
  const dimDefs = getDimensions();

  for (const metric of metrics) {
    const series = computeMetricSeries(metric, { dimensions, start, end, grain, filters }, sqlLog);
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

  // 同比/环比（仅快照模式，且仅第一个指标附加）
  if (grain === 'total' && req.compare) {
    for (const metric of metrics) {
      if (metric.type === 'composite') continue;
      const plan = planFor(metric);
      const win = plan.period === 'natural' ? { start, end } : periodWindow(plan.period, end);
      let prevWin: { start: string; end: string };
      if (req.compare === 'yoy') {
        prevWin = { start: shiftYear(win.start, -1), end: shiftYear(win.end, -1) };
      } else {
        const days = Math.round((new Date(win.end).getTime() - new Date(win.start).getTime()) / 86400000) + 1;
        prevWin = { start: addDays(win.start, -days), end: addDays(win.end, -days) };
      }
      const prevSeries = querySeries(plan, { dimensions, start: prevWin.start, end: prevWin.end, grain: 'total', filters }, sqlLog);
      for (const r of prevSeries) {
        const k = `::${groupKey(r.dims)}`;
        const row = rowMap.get(k);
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
    // 快照模式按第一个指标降序取 TopN
    if (grain === 'total' && metrics.length > 0) {
      rows.sort((a, b) => (Number(b[metrics[0].code]) || 0) - (Number(a[metrics[0].code]) || 0));
    }
    rows = rows.slice(0, req.limit);
  }

  return { columns, rows, sql: sqlLog };
}

// 指标快照：默认窗口的当前值 + 同比 + 环比（供市场卡片/看板/预警使用）
export function metricSnapshot(code: string): { value: number | null; yoy: number | null; mom: number | null; window: { start: string; end: string } } {
  const metric = getMetricByCode(code);
  if (!metric) throw new Error(`指标不存在：${code}`);
  const end = defaultEndDate();

  const getVal = (compare: 'yoy' | 'mom' | null): { value: number | null; rate: number | null } => {
    const res = queryMetrics({ codes: [code], grain: 'total', endDate: end, compare });
    const row = res.rows[0];
    if (!row) return { value: null, rate: null };
    return {
      value: (row[code] as number) ?? null,
      rate: (row[`${code}__rate`] as number) ?? null,
    };
  };

  if (metric.type === 'composite') {
    // 复合指标：分别计算当前与上期成员值
    const res = queryMetrics({ codes: [code], grain: 'total', endDate: end });
    const value = (res.rows[0]?.[code] as number) ?? null;
    const yoyRes = queryMetrics({ codes: [code], grain: 'total', endDate: shiftYear(end, -1) });
    const prevY = (yoyRes.rows[0]?.[code] as number) ?? null;
    const momRes = queryMetrics({ codes: [code], grain: 'total', endDate: addDays(end, -30) });
    const prevM = (momRes.rows[0]?.[code] as number) ?? null;
    const rate = (cur: number | null, prev: number | null) =>
      cur !== null && prev !== null && prev !== 0 ? round(((cur - prev) / Math.abs(prev)) * 100, 2) : null;
    const plan = { period: 'last30d' as TimePeriod };
    return { value, yoy: rate(value, prevY), mom: rate(value, prevM), window: periodWindow(plan.period, end) };
  }

  const cur = getVal('yoy');
  const mom = getVal('mom');
  const plan = planFor(metric);
  const win = plan.period === 'natural' ? periodWindow('last30d', end) : periodWindow(plan.period, end);
  return { value: cur.value, yoy: cur.rate, mom: mom.rate, window: win };
}

function round(v: number, decimals: number): number {
  const p = Math.pow(10, decimals);
  return Math.round(v * p) / p;
}
