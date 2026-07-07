import type { Database } from 'better-sqlite3';

// 确定性伪随机数生成器（保证每次初始化的数据一致）
function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REGIONS: { name: string; weight: number; provinces: string[] }[] = [
  { name: '华南', weight: 0.28, provinces: ['广东', '广西', '海南'] },
  { name: '华东', weight: 0.22, provinces: ['江苏', '浙江', '上海', '山东'] },
  { name: '华中', weight: 0.14, provinces: ['湖南', '湖北', '河南'] },
  { name: '华北', weight: 0.12, provinces: ['北京', '河北', '山西'] },
  { name: '西南', weight: 0.12, provinces: ['四川', '重庆', '云南'] },
  { name: '西北', weight: 0.06, provinces: ['陕西', '甘肃'] },
  { name: '东北', weight: 0.06, provinces: ['辽宁', '吉林', '黑龙江'] },
];

const CHANNELS: { name: string; weight: number }[] = [
  { name: '传统流通', weight: 0.38 },
  { name: '现代商超', weight: 0.22 },
  { name: '餐饮', weight: 0.15 },
  { name: '电商', weight: 0.15 },
  { name: '特通', weight: 0.1 },
];

const PRODUCTS: { name: string; category: string; price: number; weight: number; costRate: number }[] = [
  { name: '东鹏特饮500ml', category: '能量饮料', price: 96, weight: 0.4, costRate: 0.56 },
  { name: '东鹏特饮250ml', category: '能量饮料', price: 55, weight: 0.2, costRate: 0.58 },
  { name: '东鹏大咖', category: '咖啡饮料', price: 78, weight: 0.1, costRate: 0.62 },
  { name: '补水啦', category: '电解质饮料', price: 72, weight: 0.15, costRate: 0.6 },
  { name: '鹏友饮茶', category: '茶饮料', price: 60, weight: 0.08, costRate: 0.64 },
  { name: '由柑柠檬茶', category: '茶饮料', price: 65, weight: 0.07, costRate: 0.64 },
];

// 月份季节因子（饮料夏季旺季）
const MONTH_FACTOR = [0.8, 0.8, 0.9, 1.0, 1.1, 1.25, 1.35, 1.35, 1.15, 1.0, 0.9, 0.85];

function fmt(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function seedWarehouse(db: Database) {
  const rng = mulberry32(20260707);
  const end = new Date();
  end.setDate(end.getDate() - 1); // 数据截至昨日
  const start = new Date(end);
  start.setFullYear(start.getFullYear() - 2);

  const insert = db.prepare(
    `INSERT INTO dw_sales_order (order_date, region, province, channel, product, category, dealer_id, terminal_id, quantity, amount, cost)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const totalDays = Math.round((end.getTime() - start.getTime()) / 86400000);

  const insertMany = db.transaction(() => {
    const cur = new Date(start);
    let dayIdx = 0;
    while (cur <= end) {
      const dateStr = fmt(cur);
      const month = cur.getMonth();
      const seasonal = MONTH_FACTOR[month];
      const growth = 1 + 0.28 * (dayIdx / totalDays); // 两年约 28% 增长
      for (const region of REGIONS) {
        for (const channel of CHANNELS) {
          for (const product of PRODUCTS) {
            if (rng() > 0.65) continue;
            const province = region.provinces[Math.floor(rng() * region.provinces.length)];
            const dealer = `D-${region.name}-${String(1 + Math.floor(rng() * 8)).padStart(2, '0')}`;
            const terminal = `T-${region.name}-${String(1 + Math.floor(rng() * 300)).padStart(4, '0')}`;
            const qty = Math.max(
              1,
              Math.round(
                42 * region.weight * 7 * channel.weight * 5 * product.weight * 6 * seasonal * growth * (0.6 + rng() * 0.8)
              )
            );
            const amount = Math.round(qty * product.price * (0.97 + rng() * 0.06) * 100) / 100;
            const cost = Math.round(amount * (product.costRate + rng() * 0.05) * 100) / 100;
            insert.run(dateStr, region.name, province, channel.name, product.name, product.category, dealer, terminal, qty, amount, cost);
          }
        }
      }
      cur.setDate(cur.getDate() + 1);
      dayIdx++;
    }
  });
  insertMany();
}

export function seed(db: Database) {
  const now = new Date().toISOString();

  // 用户
  const insUser = db.prepare('INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)');
  insUser.run('admin', 'dp123456', '平台管理员', 'admin');
  insUser.run('developer', 'dp123456', '张数据', 'developer');
  insUser.run('analyst', 'dp123456', '李业务', 'analyst');

  // 数据源与模型
  db.prepare("INSERT INTO datasources (name, type, description, status) VALUES (?, ?, ?, ?)").run(
    '东鹏数据仓库',
    'SQLite',
    '演示数据仓库：含近两年销售订单明细（内置模拟数据）',
    'connected'
  );
  const fields = JSON.stringify([
    { name: 'order_date', label: '订单日期', ftype: 'time', dataType: 'DATE' },
    { name: 'region', label: '大区', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'province', label: '省份', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'channel', label: '渠道', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'product', label: '产品', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'category', label: '品类', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'dealer_id', label: '经销商', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'terminal_id', label: '终端网点', ftype: 'dimension', dataType: 'TEXT' },
    { name: 'quantity', label: '销量(箱)', ftype: 'measure', dataType: 'INTEGER' },
    { name: 'amount', label: '销售金额(元)', ftype: 'measure', dataType: 'REAL' },
    { name: 'cost', label: '销售成本(元)', ftype: 'measure', dataType: 'REAL' },
  ]);
  db.prepare('INSERT INTO models (datasource_id, name, table_name, description, fields) VALUES (1, ?, ?, ?, ?)').run(
    '销售订单事实表',
    'dw_sales_order',
    '每日销售订单汇总事实表，粒度：日期×区域×渠道×产品×经销商',
    fields
  );

  // 指标目录
  const insCat = db.prepare('INSERT INTO catalogs (name, parent_id, sort) VALUES (?, ?, ?)');
  const salesDomain = insCat.run('销售域', null, 1).lastInsertRowid as number;
  const overall = insCat.run('整体业绩', salesDomain, 1).lastInsertRowid as number;
  const channelPerf = insCat.run('渠道业绩', salesDomain, 2).lastInsertRowid as number;
  const financeDomain = insCat.run('财务域', null, 2).lastInsertRowid as number;
  const channelDomain = insCat.run('渠道域', null, 3).lastInsertRowid as number;
  const productDomain = insCat.run('产品域', null, 4).lastInsertRowid as number;

  // 维度
  const insDim = db.prepare('INSERT INTO dimensions (code, name, field, description) VALUES (?, ?, ?, ?)');
  insDim.run('region', '大区', 'region', '销售大区：华南/华东/华中/华北/西南/西北/东北');
  insDim.run('province', '省份', 'province', '省级行政区');
  insDim.run('channel', '渠道', 'channel', '销售渠道：传统流通/现代商超/餐饮/电商/特通');
  insDim.run('product', '产品', 'product', '产品 SKU');
  insDim.run('category', '品类', 'category', '产品品类');
  insDim.run('dealer_id', '经销商', 'dealer_id', '经销商编码');

  // 业务限定
  const insQ = db.prepare('INSERT INTO qualifiers (code, name, field, operator, value, description) VALUES (?, ?, ?, ?, ?, ?)');
  const qMs = insQ.run('q_ms', '现代商超渠道', 'channel', '=', '现代商超', '限定渠道为现代商超').lastInsertRowid as number;
  const qEc = insQ.run('q_ec', '电商渠道', 'channel', '=', '电商', '限定渠道为电商').lastInsertRowid as number;
  const qCt = insQ.run('q_ct', '餐饮渠道', 'channel', '=', '餐饮', '限定渠道为餐饮').lastInsertRowid as number;
  const qNy = insQ.run('q_ny', '能量饮料', 'category', '=', '能量饮料', '限定品类为能量饮料').lastInsertRowid as number;
  insQ.run('q_south', '华南大区', 'region', '=', '华南', '限定大区为华南');

  // 指标
  const allDims = JSON.stringify(['region', 'province', 'channel', 'product', 'category', 'dealer_id']);
  const insM = db.prepare(`INSERT INTO metrics
    (code, name, alias, type, catalog_id, model_id, agg, measure_expr, parent_metric_id, time_period, qualifier_ids, formula, unit, decimals, description, owner, visibility, status, dimension_codes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const atomic = (code: string, name: string, alias: string, cat: number, agg: string, expr: string, unit: string, dec: number, desc: string, vis = 'public') =>
    insM.run(code, name, alias, 'atomic', cat, 1, agg, expr, null, 'natural', '[]', null, unit, dec, desc, '张数据', vis, 'published', allDims, now, now)
      .lastInsertRowid as number;

  const xse = atomic('xse', '销售额', '销售金额,营收,GMV,销售收入', overall, 'SUM', 'amount', '元', 0, '统计周期内所有已成交订单的含税销售金额之和。数据来源：销售订单事实表。');
  const xl = atomic('xl', '销量', '销售量,销售箱数', overall, 'SUM', 'quantity', '箱', 0, '统计周期内所有已成交订单的销售数量（箱）之和。');
  const cb = atomic('cb', '销售成本', '成本', financeDomain, 'SUM', 'cost', '元', 0, '统计周期内已成交订单对应的产品成本之和。', 'restricted');
  const dds = atomic('dds', '订单数', '订单量,成交单数', overall, 'COUNT', 'id', '单', 0, '统计周期内的订单记录条数。');
  const ml = atomic('ml', '毛利', '毛利润,毛利额', financeDomain, 'EXPR', 'SUM(amount) - SUM(cost)', '元', 0, '毛利 = 销售额 - 销售成本。');
  const jxs = atomic('jxs', '活跃经销商数', '经销商数量,经销商', channelDomain, 'COUNT_DISTINCT', 'dealer_id', '家', 0, '统计周期内有成交记录的经销商去重数量。');
  atomic('wds', '动销终端数', '终端数,网点数,终端网点', channelDomain, 'COUNT_DISTINCT', 'terminal_id', '个', 0, '统计周期内有成交记录的终端网点去重数量。');

  const derived = (code: string, name: string, alias: string, cat: number, parent: number, period: string, quals: number[], desc: string, status = 'published', owner = '张数据') =>
    insM.run(code, name, alias, 'derived', cat, null, null, null, parent, period, JSON.stringify(quals), null, '', 0, desc, owner, 'public', status, allDims, now, now)
      .lastInsertRowid as number;

  derived('xse_7d', '近7天销售额', '最近一周销售额,周销售额', overall, xse, 'last7d', [], '最近 7 个自然日的销售额合计（滚动窗口）。');
  derived('xse_30d', '近30天销售额', '最近一个月销售额', overall, xse, 'last30d', [], '最近 30 个自然日的销售额合计（滚动窗口）。');
  derived('xse_mtd', '当月销售额', '本月销售额,月累计销售额', overall, xse, 'mtd', [], '本自然月 1 日至今的销售额累计。');
  derived('xse_ytd', '年累计销售额', '今年销售额,YTD销售额', overall, xse, 'ytd', [], '本自然年 1 月 1 日至今的销售额累计。');
  derived('xse_ms', '现代商超销售额', '商超销售额,KA销售额', channelPerf, xse, 'natural', [qMs], '现代商超渠道的销售额（业务限定：渠道=现代商超）。');
  derived('xse_ec', '电商销售额', '线上销售额,电商渠道销售额', channelPerf, xse, 'natural', [qEc], '电商渠道的销售额（业务限定：渠道=电商）。');
  derived('xl_ny', '能量饮料销量', '特饮销量,能量饮料销售量', productDomain, xl, 'natural', [qNy], '能量饮料品类（东鹏特饮系列）的销量。');
  derived('xl_ytd', '年累计销量', '今年销量', overall, xl, 'ytd', [], '本自然年 1 月 1 日至今的销量累计。');
  // 草稿指标：演示发布审批流程
  derived('xse_ct', '餐饮渠道销售额', '餐饮销售额', channelPerf, xse, 'natural', [qCt], '餐饮渠道的销售额（业务限定：渠道=餐饮）。', 'draft', '张数据');

  const composite = (code: string, name: string, alias: string, cat: number, formula: string, unit: string, dec: number, desc: string) =>
    insM.run(code, name, alias, 'composite', cat, null, null, null, null, 'natural', '[]', formula, unit, dec, desc, '张数据', 'public', 'published', allDims, now, now);

  composite('mll', '毛利率', '毛利率水平,利润率', financeDomain, 'ml / xse * 100', '%', 2, '毛利率 = 毛利 / 销售额 × 100%。');
  composite('ddje', '单均金额', '平均订单金额,客单价', overall, 'xse / dds', '元', 2, '单均金额 = 销售额 / 订单数。');
  composite('jxs_avg', '经销商均销', '经销商平均销售额,单商均销', channelDomain, 'xse / jxs', '元', 0, '经销商均销 = 销售额 / 活跃经销商数。');

  // 预警规则
  const insRule = db.prepare('INSERT INTO alert_rules (metric_id, name, condition, threshold, enabled) VALUES (?, ?, ?, ?, 1)');
  const xse7dId = (db.prepare("SELECT id FROM metrics WHERE code = 'xse_7d'").get() as { id: number }).id;
  const mllId = (db.prepare("SELECT id FROM metrics WHERE code = 'mll'").get() as { id: number }).id;
  insRule.run(xse7dId, '近7天销售额同比下滑超10%预警', 'yoy_down', 10);
  insRule.run(mllId, '毛利率低于40%预警', 'lt', 40);

  // API Key
  db.prepare('INSERT INTO api_keys (name, key, enabled, created_at) VALUES (?, ?, 1, ?)').run('演示应用', 'dpk_demo_1234567890abcdef', now);

  // 数仓演示数据
  seedWarehouse(db);
}
