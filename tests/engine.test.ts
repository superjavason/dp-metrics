import { describe, it, expect, beforeAll } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';

let getDb: typeof import('../src/lib/db').getDb;
let queryMetrics: typeof import('../src/lib/engine').queryMetrics;
let metricSnapshot: typeof import('../src/lib/engine').metricSnapshot;
let defaultEndDate: typeof import('../src/lib/engine').defaultEndDate;
let evalFormula: typeof import('../src/lib/formula').evalFormula;
let validateFormula: typeof import('../src/lib/formula').validateFormula;
let toSqlExpr: typeof import('../src/lib/formula').toSqlExpr;
let resolveWindow: typeof import('../src/lib/windows').resolveWindow;
let monthEnd: typeof import('../src/lib/windows').monthEnd;
let parseQuestion: typeof import('../src/lib/chatbi').parseQuestion;
let buildLineage: typeof import('../src/lib/lineage').buildLineage;
let generateInstance: typeof import('../src/lib/instances').generateInstance;
let instanceRanges: typeof import('../src/lib/instances').instanceRanges;
let isDue: typeof import('../src/lib/scheduler').isDue;
let refreshDataset: typeof import('../src/lib/datasets').refreshDataset;
let buildPushPayload: typeof import('../src/lib/push').buildPushPayload;
let getPushConfig: typeof import('../src/lib/push').getPushConfig;

beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dpm-test-'));
  process.env.DP_METRICS_DB = path.join(dir, 'test.db');
  process.env.PUSH_RETRY_INTERVAL_MS = '10';
  ({ getDb } = await import('../src/lib/db'));
  ({ queryMetrics, metricSnapshot, defaultEndDate } = await import('../src/lib/engine'));
  ({ evalFormula, validateFormula, toSqlExpr } = await import('../src/lib/formula'));
  ({ resolveWindow, monthEnd } = await import('../src/lib/windows'));
  ({ parseQuestion } = await import('../src/lib/chatbi'));
  ({ buildLineage } = await import('../src/lib/lineage'));
  ({ generateInstance, instanceRanges } = await import('../src/lib/instances'));
  ({ isDue } = await import('../src/lib/scheduler'));
  ({ refreshDataset } = await import('../src/lib/datasets'));
  ({ buildPushPayload, getPushConfig } = await import('../src/lib/push'));
  getDb();
}, 180000);

function manualSum(sql: string, ...params: any[]): number {
  const r = getDb().prepare(sql).get(...params) as any;
  return Number(r.v);
}

describe('公式：求值与SQL生成', () => {
  it('四则运算与优先级', () => {
    expect(evalFormula('a + b * 2', { a: 1, b: 3 })).toBe(7);
    expect(evalFormula('(a + b) * 2', { a: 1, b: 3 })).toBe(8);
  });
  it('零值保护：分母为0或NULL返回0（R2.2.5）', () => {
    expect(evalFormula('a / b', { a: 1, b: 0 })).toBe(0);
    expect(evalFormula('a / b', { a: 1, b: null })).toBe(0);
    expect(evalFormula('a / b + 5', { a: 1, b: 0 })).toBe(5);
  });
  it('支持 {A} 变量占位符写法', () => {
    expect(evalFormula('({A} / {B}) * 100', { A: 1, B: 4 })).toBe(25);
  });
  it('非法公式抛错', () => {
    expect(() => validateFormula('a; DROP TABLE x')).toThrow();
    expect(() => validateFormula('100')).toThrow();
  });
  it('SQL表达式生成：除法自动加 NULLIF 保护', () => {
    const sql = toSqlExpr('a / b * 100', { a: 'SELECT 10', b: 'SELECT 4' });
    expect(sql).toContain('NULLIF');
    expect(sql).toContain('COALESCE');
  });
});

describe('时间窗口解析', () => {
  it('MTD/QTD/YTD', () => {
    expect(resolveWindow({ wtype: 'MTD', n: null, custom_rule: null }, '2026-06-15')).toEqual({ start: '2026-06-01', end: '2026-06-15' });
    expect(resolveWindow({ wtype: 'QTD', n: null, custom_rule: null }, '2026-05-20')).toEqual({ start: '2026-04-01', end: '2026-05-20' });
    expect(resolveWindow({ wtype: 'YTD', n: null, custom_rule: null }, '2026-06-15')).toEqual({ start: '2026-01-01', end: '2026-06-15' });
  });
  it('滚动N个月与近N天', () => {
    expect(resolveWindow({ wtype: 'ROLLING_N_MONTHS', n: 12, custom_rule: null }, '2026-06-30')).toEqual({ start: '2025-07-01', end: '2026-06-30' });
    expect(resolveWindow({ wtype: 'LAST_N_DAYS', n: 7, custom_rule: null }, '2026-06-30')).toEqual({ start: '2026-06-24', end: '2026-06-30' });
  });
  it('自定义规则', () => {
    expect(resolveWindow({ wtype: 'CUSTOM', n: null, custom_rule: '-6M' }, '2026-06-15')!.start).toBe('2025-12-01');
    expect(resolveWindow({ wtype: 'CUSTOM', n: null, custom_rule: 'Q_START' }, '2026-06-15')!.start).toBe('2026-04-01');
    expect(() => resolveWindow({ wtype: 'CUSTOM', n: null, custom_rule: 'bad' }, '2026-06-15')).toThrow();
  });
  it('月末计算', () => {
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthEnd('2026-06')).toBe('2026-06-30');
  });
});

describe('指标计算引擎', () => {
  it('原子指标快照 = 手工SQL（近30天）', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'LAST_N_DAYS', n: 30, custom_rule: null }, end)!;
    const manual = manualSum('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', win.start, win.end);
    const res = await queryMetrics({ codes: ['xse'], grain: 'total', startDate: win.start, endDate: win.end });
    expect(res.rows[0].xse).toBeCloseTo(Math.round(manual), 0);
  });

  it('派生指标过滤树（现代商超）', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'LAST_N_DAYS', n: 30, custom_rule: null }, end)!;
    const manual = manualSum("SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ? AND channel = '现代商超'", win.start, win.end);
    const res = await queryMetrics({ codes: ['xse_ms'], grain: 'total', startDate: win.start, endDate: win.end });
    expect(res.rows[0].xse_ms).toBeCloseTo(Math.round(manual), 0);
  });

  it('AND/OR 嵌套过滤树（华南且(商超或电商)）', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'LAST_N_DAYS', n: 30, custom_rule: null }, end)!;
    const manual = manualSum(
      "SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ? AND region = '华南' AND (channel = '现代商超' OR channel = '电商')",
      win.start, win.end
    );
    const res = await queryMetrics({ codes: ['xse_south_kaec'], grain: 'total', startDate: win.start, endDate: win.end });
    expect(res.rows[0].xse_south_kaec).toBeCloseTo(Math.round(manual), 0);
  });

  it('QTD 时间窗口（季累计销售额）', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'QTD', n: null, custom_rule: null }, end)!;
    const manual = manualSum('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', win.start, win.end);
    const res = await queryMetrics({ codes: ['xse_qtd'], grain: 'total', endDate: end });
    expect(res.rows[0].xse_qtd).toBeCloseTo(Math.round(manual), 0);
  });

  it('链式派生（现代商超销售额 + MTD 窗口）', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'MTD', n: null, custom_rule: null }, end)!;
    const manual = manualSum("SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ? AND channel = '现代商超'", win.start, win.end);
    const res = await queryMetrics({ codes: ['xse_ms_mtd'], grain: 'total', endDate: end });
    expect(res.rows[0].xse_ms_mtd).toBeCloseTo(Math.round(manual), 0);
  });

  it('维度表关联引用（核心经销商=钻石/金牌，JOIN dim_dealer）', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'LAST_N_DAYS', n: 30, custom_rule: null }, end)!;
    const manual = manualSum(
      `SELECT SUM(f.amount) AS v FROM dw_sales_order f LEFT JOIN dim_dealer j ON j.dealer_id = f.dealer_id
       WHERE f.order_date >= ? AND f.order_date <= ? AND j.dealer_level IN ('钻石','金牌')`,
      win.start, win.end
    );
    const res = await queryMetrics({ codes: ['xse_core'], grain: 'total', startDate: win.start, endDate: win.end });
    expect(res.rows[0].xse_core).toBeCloseTo(Math.round(manual), 0);
  });

  it('存量型指标快照（渠道库存量=基准日快照，不累加）', async () => {
    const end = defaultEndDate();
    const manual = manualSum(
      'SELECT SUM(stock_boxes) AS v FROM dw_dealer_stock WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM dw_dealer_stock WHERE snapshot_date <= ?)',
      end
    );
    const res = await queryMetrics({ codes: ['kc'], grain: 'total', endDate: end });
    expect(res.rows[0].kc).toBeCloseTo(manual, 0);
  });

  it('存量型 + 滚动12月窗口 = 各月末快照均值', async () => {
    const res = await queryMetrics({ codes: ['kc_r12'], grain: 'total' });
    const val = res.rows[0].kc_r12 as number;
    expect(val).toBeGreaterThan(0);
    // 均值应介于全期最小/最大库存之间
    const minmax = getDb().prepare('SELECT MIN(t.v) AS lo, MAX(t.v) AS hi FROM (SELECT SUM(stock_boxes) AS v FROM dw_dealer_stock GROUP BY snapshot_date) t').get() as any;
    expect(val).toBeGreaterThanOrEqual(minmax.lo);
    expect(val).toBeLessThanOrEqual(minmax.hi);
  });

  it('嵌套衍生指标递归展开（mll_gap = mll - 35）', async () => {
    const res = await queryMetrics({ codes: ['mll', 'mll_gap'], grain: 'total' });
    const row = res.rows[0];
    expect(row.mll_gap).toBeCloseTo((row.mll as number) - 35, 1);
  });

  it('衍生指标自带时间窗口统一子指标（kc_turn）', async () => {
    const res = await queryMetrics({ codes: ['kc_turn'], grain: 'total' });
    expect(res.rows[0].kc_turn).toBeGreaterThan(0);
  });

  it('维度分组守恒：各大区之和 = 总量', async () => {
    const end = defaultEndDate();
    const win = resolveWindow({ wtype: 'LAST_N_DAYS', n: 30, custom_rule: null }, end)!;
    const total = await queryMetrics({ codes: ['xse'], grain: 'total', startDate: win.start, endDate: win.end });
    const byRegion = await queryMetrics({ codes: ['xse'], dimensions: ['region'], grain: 'total', startDate: win.start, endDate: win.end });
    expect(byRegion.rows.length).toBe(7);
    const sum = byRegion.rows.reduce((acc, r) => acc + (r.xse as number), 0);
    expect(sum).toBeCloseTo(total.rows[0].xse as number, -1);
  });

  it('维度表字段作为分组维度（按经销商等级分组）', async () => {
    const res = await queryMetrics({ codes: ['xse'], dimensions: ['dealer_level'], grain: 'total' });
    expect(res.rows.length).toBeGreaterThanOrEqual(2);
    expect(res.rows.every((r) => ['钻石', '金牌', '银牌', '普通'].includes(String(r.dealer_level)))).toBe(true);
  });

  it('同比快照返回上期值与增长率', async () => {
    const res = await queryMetrics({ codes: ['xse'], grain: 'total', compare: 'yoy' });
    expect(res.rows[0].xse__prev).toBeTypeOf('number');
    expect(res.rows[0].xse__rate).toBeTypeOf('number');
  });

  it('指标快照含同比环比', async () => {
    const snap = await metricSnapshot('xse_7d');
    expect(snap.value).toBeGreaterThan(0);
    expect(snap.yoy).not.toBeNull();
  });

  it('未知指标/维度报错', async () => {
    await expect(queryMetrics({ codes: ['nope'] })).rejects.toThrow(/指标不存在/);
    await expect(queryMetrics({ codes: ['xse'], dimensions: ['nope'] })).rejects.toThrow(/维度不存在/);
  });
});

describe('指标实例生成', () => {
  const lastFullMonth = (() => {
    const d = new Date();
    d.setDate(0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();

  it('基准日期为基准月最后一天（R2.2.1）', () => {
    const r = instanceRanges('2026-03');
    expect(r.mtd).toEqual({ start: '2026-03-01', end: '2026-03-31' });
    expect(r.qtd).toEqual({ start: '2026-01-01', end: '2026-03-31' });
    expect(r.ytd).toEqual({ start: '2026-01-01', end: '2026-03-31' });
  });

  it('Flow 原子指标实例 MTD/QTD/YTD = 手工SQL', async () => {
    const m = getDb().prepare("SELECT id FROM metrics WHERE code = 'xse'").get() as any;
    const inst = await generateInstance(m.id, lastFullMonth);
    const r = instanceRanges(lastFullMonth);
    expect(inst.mtd).toBeCloseTo(Math.round(manualSum('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', r.mtd.start, r.mtd.end)), 0);
    expect(inst.qtd).toBeCloseTo(Math.round(manualSum('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', r.qtd.start, r.qtd.end)), 0);
    expect(inst.ytd).toBeCloseTo(Math.round(manualSum('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', r.ytd.start, r.ytd.end)), 0);
  });

  it('Stock 指标实例：三个周期均为基准月末快照', async () => {
    const m = getDb().prepare("SELECT id FROM metrics WHERE code = 'kc'").get() as any;
    const inst = await generateInstance(m.id, lastFullMonth);
    expect(inst.mtd).toBe(inst.qtd);
    expect(inst.qtd).toBe(inst.ytd);
    expect(inst.mtd).toBeGreaterThan(0);
  });

  it('衍生指标实例查询层计算（毛利率）且与成员一致', async () => {
    const mll = getDb().prepare("SELECT id FROM metrics WHERE code = 'mll'").get() as any;
    const inst = await generateInstance(mll.id, lastFullMonth);
    const r = instanceRanges(lastFullMonth);
    const ml = manualSum('SELECT SUM(amount) - SUM(cost) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', r.mtd.start, r.mtd.end);
    const xse = manualSum('SELECT SUM(amount) AS v FROM dw_sales_order WHERE order_date >= ? AND order_date <= ?', r.mtd.start, r.mtd.end);
    expect(inst.mtd).toBeCloseTo((ml / xse) * 100, 1);
  });

  it('同月重新生成覆盖原数据（R2.2.2）', async () => {
    const m = getDb().prepare("SELECT id FROM metrics WHERE code = 'xl'").get() as any;
    await generateInstance(m.id, lastFullMonth);
    await generateInstance(m.id, lastFullMonth);
    const cnt = getDb().prepare('SELECT COUNT(*) AS c FROM metric_instances WHERE metric_id = ? AND base_month = ?').get(m.id, lastFullMonth) as any;
    expect(cnt.c).toBe(1);
  });

  it('嵌套衍生指标实例（mll_gap）', async () => {
    const gap = getDb().prepare("SELECT id FROM metrics WHERE code = 'mll_gap'").get() as any;
    const mll = getDb().prepare("SELECT id FROM metrics WHERE code = 'mll'").get() as any;
    const gapInst = await generateInstance(gap.id, lastFullMonth);
    const mllInst = await generateInstance(mll.id, lastFullMonth);
    expect(gapInst.mtd).toBeCloseTo((mllInst.mtd as number) - 35, 1);
  });
});

describe('主题数据集', () => {
  it('创建并刷新数据集 → 结果表落库（全量覆盖）', async () => {
    const db = getDb();
    db.prepare(
      `INSERT INTO datasets (code, name, theme, metrics, dimensions, grain, range_days, schedule_cycle, schedule_time) VALUES
       ('ds_test', '测试数据集', '销售分析', '[{"code":"xse","alias":"销售额"},{"code":"mll","alias":"毛利率"}]', '[{"code":"region","alias":"大区"}]', 'month', 120, 'day', '08:00')`
    ).run();
    const ds = db.prepare("SELECT id FROM datasets WHERE code = 'ds_test'").get() as any;
    const res = await refreshDataset(ds.id);
    expect(res.rows).toBeGreaterThan(0);
    const data = db.prepare(`SELECT * FROM ${res.table} LIMIT 5`).all() as any[];
    expect(data.length).toBeGreaterThan(0);
    expect(Object.keys(data[0])).toContain('xse');
    expect(Object.keys(data[0])).toContain('region');
    // 再次刷新为全量覆盖，行数不翻倍
    const res2 = await refreshDataset(ds.id);
    expect(res2.rows).toBe(res.rows);
  });
});

describe('调度器', () => {
  it('日任务到期判断', () => {
    const now = new Date('2026-07-07T09:30:00');
    expect(isDue({ cycle: 'day', time: '08:00', day: null, last_run_at: null }, now)).toBe(true);
    expect(isDue({ cycle: 'day', time: '10:00', day: null, last_run_at: null }, now)).toBe(false);
    expect(isDue({ cycle: 'day', time: '08:00', day: null, last_run_at: '2026-07-07T08:00:05' }, now)).toBe(false);
  });
  it('周/月任务执行日匹配', () => {
    const tue = new Date('2026-07-07T09:00:00'); // 周二、7号
    expect(isDue({ cycle: 'week', time: '08:00', day: 2, last_run_at: null }, tue)).toBe(true);
    expect(isDue({ cycle: 'week', time: '08:00', day: 3, last_run_at: null }, tue)).toBe(false);
    expect(isDue({ cycle: 'month', time: '08:00', day: 7, last_run_at: null }, tue)).toBe(true);
    expect(isDue({ cycle: 'month', time: '08:00', day: 8, last_run_at: null }, tue)).toBe(false);
  });
});

describe('企微推送', () => {
  it('推送数据构建：实例缺失自动计算，记录×字段映射', async () => {
    const config = getPushConfig(1);
    const { payload, warnings } = await buildPushPayload(config, config.base_month);
    expect(payload.update_mode).toBe('overwrite');
    expect(payload.records.length).toBe(4);
    const rec = payload.records.find((r) => r.record_id === 'rec_xse')!;
    expect(rec.values.fld_mtd).toBeTypeOf('number');
    expect(rec.values.fld_ytd).toBeTypeOf('number');
    expect(warnings.length).toBe(0);
  });
});

describe('智能问答与血缘', () => {
  it('问答解析仍正常', () => {
    const p = parseQuestion('近30天各大区的销售额');
    expect(p.ok).toBe(true);
    expect(p.metric!.code).toBe('xse');
  });
  it('血缘：衍生指标上游含原子/模型/数据源', () => {
    const mll = getDb().prepare("SELECT id FROM metrics WHERE code = 'mll'").get() as any;
    const g = buildLineage(mll.id);
    const cats = g.nodes.map((n) => n.category);
    expect(cats).toContain('datasource');
    expect(cats).toContain('model');
    expect(cats).toContain('atomic');
  });
});
