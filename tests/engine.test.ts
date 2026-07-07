import { describe, it, expect, beforeAll } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';

let getDb: typeof import('../src/lib/db').getDb;
let queryMetrics: typeof import('../src/lib/engine').queryMetrics;
let metricSnapshot: typeof import('../src/lib/engine').metricSnapshot;
let defaultEndDate: typeof import('../src/lib/engine').defaultEndDate;
let periodWindow: typeof import('../src/lib/engine').periodWindow;
let evalFormula: typeof import('../src/lib/formula').evalFormula;
let validateFormula: typeof import('../src/lib/formula').validateFormula;
let parseQuestion: typeof import('../src/lib/chatbi').parseQuestion;
let buildLineage: typeof import('../src/lib/lineage').buildLineage;

beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dpm-test-'));
  process.env.DP_METRICS_DB = path.join(dir, 'test.db');
  ({ getDb } = await import('../src/lib/db'));
  ({ queryMetrics, metricSnapshot, defaultEndDate, periodWindow } = await import('../src/lib/engine'));
  ({ evalFormula, validateFormula } = await import('../src/lib/formula'));
  ({ parseQuestion } = await import('../src/lib/chatbi'));
  ({ buildLineage } = await import('../src/lib/lineage'));
  getDb(); // 触发建库与种子数据
}, 120000);

describe('公式求值器', () => {
  it('四则运算与优先级', () => {
    expect(evalFormula('a + b * 2', { a: 1, b: 3 })).toBe(7);
    expect(evalFormula('(a + b) * 2', { a: 1, b: 3 })).toBe(8);
    expect(evalFormula('a / b * 100', { a: 1, b: 4 })).toBe(25);
    expect(evalFormula('-a + 5', { a: 2 })).toBe(3);
  });
  it('除零与空值返回 null', () => {
    expect(evalFormula('a / b', { a: 1, b: 0 })).toBeNull();
    expect(evalFormula('a + b', { a: 1, b: null })).toBeNull();
  });
  it('非法公式抛错', () => {
    expect(() => validateFormula('a; DROP TABLE x')).toThrow();
    expect(() => validateFormula('100')).toThrow();
    expect(() => validateFormula('a + ')).toThrow();
  });
});

describe('指标计算引擎', () => {
  it('原子指标快照 = 手工 SQL 汇总（近30天）', () => {
    const end = defaultEndDate();
    const { start } = periodWindow('last30d', end);
    const manual = getDb()
      .prepare('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?')
      .get(start, end) as any;
    const res = queryMetrics({ codes: ['xse'], grain: 'total', startDate: start, endDate: end });
    expect(res.rows.length).toBe(1);
    expect(res.rows[0].xse).toBeCloseTo(Math.round(manual.v), 0);
  });

  it('派生指标叠加业务限定（现代商超销售额）', () => {
    const end = defaultEndDate();
    const { start } = periodWindow('last30d', end);
    const manual = getDb()
      .prepare("SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ? AND channel = '现代商超'")
      .get(start, end) as any;
    const res = queryMetrics({ codes: ['xse_ms'], grain: 'total', startDate: start, endDate: end });
    expect(res.rows[0].xse_ms).toBeCloseTo(Math.round(manual.v), 0);
  });

  it('派生指标统计周期（近7天窗口）', () => {
    const end = defaultEndDate();
    const { start } = periodWindow('last7d', end);
    const manual = getDb()
      .prepare('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?')
      .get(start, end) as any;
    const res = queryMetrics({ codes: ['xse_7d'], grain: 'total', endDate: end });
    expect(res.rows[0].xse_7d).toBeCloseTo(Math.round(manual.v), 0);
  });

  it('复合指标 = 成员指标公式计算（毛利率）', () => {
    const end = defaultEndDate();
    const { start } = periodWindow('last30d', end);
    const res = queryMetrics({ codes: ['mll', 'ml', 'xse'], grain: 'total', startDate: start, endDate: end });
    const row = res.rows[0];
    const expected = ((row.ml as number) / (row.xse as number)) * 100;
    expect(row.mll).toBeCloseTo(expected, 1);
  });

  it('维度分组：各大区销售额之和 = 总销售额', () => {
    const end = defaultEndDate();
    const { start } = periodWindow('last30d', end);
    const total = queryMetrics({ codes: ['xse'], grain: 'total', startDate: start, endDate: end });
    const byRegion = queryMetrics({ codes: ['xse'], dimensions: ['region'], grain: 'total', startDate: start, endDate: end });
    expect(byRegion.rows.length).toBe(7);
    const sum = byRegion.rows.reduce((acc, r) => acc + (r.xse as number), 0);
    expect(sum).toBeCloseTo(total.rows[0].xse as number, -1);
  });

  it('月粒度趋势返回按月序列', () => {
    const end = defaultEndDate();
    const year = end.slice(0, 4);
    const res = queryMetrics({ codes: ['xse'], grain: 'month', startDate: `${year}-01-01`, endDate: end });
    expect(res.rows.length).toBeGreaterThan(3);
    expect(String(res.rows[0]._time)).toMatch(/^\d{4}-\d{2}$/);
  });

  it('同比快照返回上期值与增长率', () => {
    const res = queryMetrics({ codes: ['xse'], grain: 'total', compare: 'yoy' });
    const row = res.rows[0];
    expect(row.xse__prev).toBeTypeOf('number');
    expect(row.xse__rate).toBeTypeOf('number');
  });

  it('指标快照含同比环比', () => {
    const snap = metricSnapshot('xse_7d');
    expect(snap.value).toBeGreaterThan(0);
    expect(snap.yoy).not.toBeNull();
  });

  it('未知指标/维度报错', () => {
    expect(() => queryMetrics({ codes: ['nope'] })).toThrow(/指标不存在/);
    expect(() => queryMetrics({ codes: ['xse'], dimensions: ['nope'] })).toThrow(/维度不存在/);
  });
});

describe('智能问答解析', () => {
  it('解析维度+时间+指标', () => {
    const p = parseQuestion('近30天各大区的销售额');
    expect(p.ok).toBe(true);
    expect(p.metric!.code).toBe('xse');
    expect(p.query!.dimensions).toEqual(['region']);
    expect(p.chartType).toBe('bar');
  });
  it('解析趋势问题', () => {
    const p = parseQuestion('今年毛利率趋势');
    expect(p.ok).toBe(true);
    expect(p.metric!.code).toBe('mll');
    expect(p.chartType).toBe('line');
    expect(p.query!.grain).toBe('month');
  });
  it('解析TopN', () => {
    const p = parseQuestion('上月销量top5的产品');
    expect(p.ok).toBe(true);
    expect(p.metric!.code).toBe('xl');
    expect(p.query!.limit).toBe(5);
    expect(p.query!.dimensions).toContain('product');
  });
  it('别名匹配', () => {
    const p = parseQuestion('今年GMV是多少');
    expect(p.ok).toBe(true);
    expect(p.metric!.code).toBe('xse');
  });
  it('无法识别时给出引导', () => {
    const p = parseQuestion('今天天气怎么样');
    expect(p.ok).toBe(false);
    expect(p.message).toContain('已发布指标');
  });
});

describe('血缘分析', () => {
  it('复合指标上游含原子指标/模型/数据源', () => {
    const mll = getDb().prepare("SELECT id FROM metrics WHERE code = 'mll'").get() as any;
    const g = buildLineage(mll.id);
    const cats = g.nodes.map((n) => n.category);
    expect(cats).toContain('datasource');
    expect(cats).toContain('model');
    expect(cats).toContain('atomic');
    expect(cats).toContain('composite');
    expect(g.edges.length).toBeGreaterThan(3);
  });
  it('原子指标下游含派生与复合指标', () => {
    const xse = getDb().prepare("SELECT id FROM metrics WHERE code = 'xse'").get() as any;
    const g = buildLineage(xse.id);
    const cats = g.nodes.map((n) => n.category);
    expect(cats).toContain('derived');
    expect(cats).toContain('composite');
  });
});
