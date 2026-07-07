import type { Database } from 'better-sqlite3';
import { encrypt } from './crypto';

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

const DEALER_LEVELS = ['钻石', '金牌', '银牌', '普通'];
const MONTH_FACTOR = [0.8, 0.8, 0.9, 1.0, 1.1, 1.25, 1.35, 1.35, 1.15, 1.0, 0.9, 0.85];

function fmt(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 生成演示数仓（订单事实表 + 经销商库存快照表 + 经销商维度表）
export function seedWarehouse(db: Database) {
  const rng = mulberry32(20260707);
  const end = new Date();
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setFullYear(start.getFullYear() - 2);
  const totalDays = Math.round((end.getTime() - start.getTime()) / 86400000);

  // 经销商维度表：每大区 8 家
  const dealers: { id: string; region: string; level: string }[] = [];
  const insDealer = db.prepare('INSERT INTO dim_dealer (dealer_id, dealer_name, dealer_level, region, cooperate_since) VALUES (?, ?, ?, ?, ?)');
  for (const region of REGIONS) {
    for (let i = 1; i <= 8; i++) {
      const id = `D-${region.name}-${String(i).padStart(2, '0')}`;
      const level = DEALER_LEVELS[Math.floor(rng() * 4)];
      dealers.push({ id, region: region.name, level });
      insDealer.run(id, `${region.name}${['盛达', '恒通', '联华', '广源', '汇丰', '兴旺', '润泽', '嘉美'][i - 1]}商贸`, level, region.name, `20${18 + Math.floor(rng() * 7)}-0${1 + Math.floor(rng() * 9)}-01`);
    }
  }

  const insOrder = db.prepare(
    `INSERT INTO dw_sales_order (order_date, region, province, channel, product, category, dealer_id, terminal_id, quantity, amount, cost)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insStock = db.prepare(
    'INSERT INTO dw_dealer_stock (snapshot_date, region, dealer_id, stock_boxes, receivable) VALUES (?, ?, ?, ?, ?)'
  );

  // 库存随机游走初值
  const stockState = new Map<string, number>();
  dealers.forEach((d) => stockState.set(d.id, 2000 + Math.floor(rng() * 3000)));

  const run = db.transaction(() => {
    const cur = new Date(start);
    let dayIdx = 0;
    while (cur <= end) {
      const dateStr = fmt(cur);
      const month = cur.getMonth();
      const seasonal = MONTH_FACTOR[month];
      const growth = 1 + 0.28 * (dayIdx / totalDays);
      for (const region of REGIONS) {
        for (const channel of CHANNELS) {
          for (const product of PRODUCTS) {
            if (rng() > 0.65) continue;
            const province = region.provinces[Math.floor(rng() * region.provinces.length)];
            const dealer = `D-${region.name}-${String(1 + Math.floor(rng() * 8)).padStart(2, '0')}`;
            const terminal = `T-${region.name}-${String(1 + Math.floor(rng() * 300)).padStart(4, '0')}`;
            const qty = Math.max(1, Math.round(42 * region.weight * 7 * channel.weight * 5 * product.weight * 6 * seasonal * growth * (0.6 + rng() * 0.8)));
            const amount = Math.round(qty * product.price * (0.97 + rng() * 0.06) * 100) / 100;
            const cost = Math.round(amount * (product.costRate + rng() * 0.05) * 100) / 100;
            insOrder.run(dateStr, region.name, province, channel.name, product.name, product.category, dealer, terminal, qty, amount, cost);
          }
        }
      }
      // 库存快照（存量型演示数据：随机游走 + 季节因子）
      for (const d of dealers) {
        const prev = stockState.get(d.id)!;
        const next = Math.max(300, Math.round(prev + (rng() - 0.48) * 300 + seasonal * 20));
        stockState.set(d.id, next);
        insStock.run(dateStr, d.region, d.id, next, Math.round(next * 90 * (0.5 + rng() * 0.3)));
      }
      cur.setDate(cur.getDate() + 1);
      dayIdx++;
    }
  });
  run();
}

export function seed(db: Database) {
  const now = new Date().toISOString();

  // 用户
  const insUser = db.prepare('INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)');
  insUser.run('admin', 'dp123456', '平台管理员', 'admin');
  insUser.run('developer', 'dp123456', '张数据', 'developer');
  insUser.run('analyst', 'dp123456', '李业务', 'analyst');

  // 数据源：内置演示库 + 远程 PostgreSQL（需求 C1.1，指向本机 dp-pg 容器）
  const insDs = db.prepare(
    'INSERT INTO datasources (code, name, type, host, port, username, password_enc, database, description, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
  );
  insDs.run('ds_builtin', '东鹏演示数仓(内置)', 'builtin', null, null, null, null, null, '内置 SQLite 演示数仓，开箱即用');
  insDs.run('ds_pg', '东鹏PG数仓(远程)', 'postgres', 'localhost', 55432, 'postgres', encrypt('postgres'), 'dp_dw', '远程 PostgreSQL 数据仓库（需求约束 C1.1）。执行 pnpm seed:pg 初始化演示数据');

  // 来源表（数据模型）
  const salesFields = JSON.stringify([
    { name: 'order_date', label: '订单日期', dataType: 'DATE', aggregatable: false, ftype: 'time' },
    { name: 'region', label: '大区', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'province', label: '省份', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'channel', label: '渠道', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'product', label: '产品', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'category', label: '品类', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'dealer_id', label: '经销商', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'terminal_id', label: '终端网点', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'quantity', label: '销量(箱)', dataType: 'INTEGER', aggregatable: true, ftype: 'measure' },
    { name: 'amount', label: '销售金额(元)', dataType: 'REAL', aggregatable: true, ftype: 'measure' },
    { name: 'cost', label: '销售成本(元)', dataType: 'REAL', aggregatable: true, ftype: 'measure' },
  ]);
  const stockFields = JSON.stringify([
    { name: 'snapshot_date', label: '快照日期', dataType: 'DATE', aggregatable: false, ftype: 'time' },
    { name: 'region', label: '大区', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'dealer_id', label: '经销商', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'stock_boxes', label: '库存(箱)', dataType: 'INTEGER', aggregatable: true, ftype: 'measure' },
    { name: 'receivable', label: '应收账款(元)', dataType: 'REAL', aggregatable: true, ftype: 'measure' },
  ]);
  const dealerFields = JSON.stringify([
    { name: 'dealer_id', label: '经销商编码', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'dealer_name', label: '经销商名称', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'dealer_level', label: '经销商等级', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'region', label: '所属大区', dataType: 'TEXT', aggregatable: false, ftype: 'dimension' },
    { name: 'cooperate_since', label: '合作起始', dataType: 'DATE', aggregatable: false, ftype: 'dimension' },
  ]);
  const insModel = db.prepare(
    'INSERT INTO models (code, datasource_id, name, table_name, time_field, description, fields, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
  );
  const mSales = insModel.run('m_sales', 1, '销售订单事实表', 'dw_sales_order', 'order_date', '每日销售订单汇总，粒度：日期×区域×渠道×产品×经销商', salesFields).lastInsertRowid as number;
  const mStock = insModel.run('m_stock', 1, '经销商库存快照表', 'dw_dealer_stock', 'snapshot_date', '每日经销商库存与应收快照（存量型数据）', stockFields).lastInsertRowid as number;
  const mDealer = insModel.run('m_dim_dealer', 1, '经销商维度表', 'dim_dealer', '', '经销商主数据（维度表，供表关联引用）', dealerFields).lastInsertRowid as number;

  // 指标目录
  const insCat = db.prepare('INSERT INTO catalogs (name, parent_id, sort) VALUES (?, ?, ?)');
  const salesDomain = insCat.run('销售域', null, 1).lastInsertRowid as number;
  const overall = insCat.run('整体业绩', salesDomain, 1).lastInsertRowid as number;
  const channelPerf = insCat.run('渠道业绩', salesDomain, 2).lastInsertRowid as number;
  const financeDomain = insCat.run('财务域', null, 2).lastInsertRowid as number;
  const channelDomain = insCat.run('渠道域', null, 3).lastInsertRowid as number;
  const productDomain = insCat.run('产品域', null, 4).lastInsertRowid as number;
  const supplyDomain = insCat.run('供应链域', null, 5).lastInsertRowid as number;

  // 时间窗口（内置）
  const insWin = db.prepare('INSERT INTO time_windows (code, name, wtype, n, custom_rule, description, builtin, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
  const wNatural = insWin.run('NATURAL', '自然周期', 'NATURAL', null, null, '跟随查询时间范围，不做窗口变换', 1).lastInsertRowid as number;
  const wLast7 = insWin.run('LAST_7D', '近7天', 'LAST_N_DAYS', 7, null, '基准日前推7个自然日（滚动窗口）', 1).lastInsertRowid as number;
  const wLast30 = insWin.run('LAST_30D', '近30天', 'LAST_N_DAYS', 30, null, '基准日前推30个自然日（滚动窗口）', 1).lastInsertRowid as number;
  const wMtd = insWin.run('MTD', '月累计', 'MTD', null, null, 'Flow累加当月1日至基准日；Stock取基准日快照', 1).lastInsertRowid as number;
  const wQtd = insWin.run('QTD', '季累计', 'QTD', null, null, 'Flow累加当季首日至基准日；Stock取基准日快照', 1).lastInsertRowid as number;
  const wYtd = insWin.run('YTD', '年累计', 'YTD', null, null, 'Flow累加当年1月至基准日；Stock取基准日快照', 1).lastInsertRowid as number;
  const wR12 = insWin.run('ROLLING_12M', '滚动12个月', 'ROLLING_N_MONTHS', 12, null, 'Flow累加过去12个月；Stock取月末值求平均', 1).lastInsertRowid as number;
  insWin.run('ROLLING_13M', '滚动13个月', 'ROLLING_N_MONTHS', 13, null, 'Flow累加过去13个月；Stock取月末值求平均', 1);

  // 维度（事实表字段 + 维度表关联引用）
  const insDim = db.prepare('INSERT INTO dimensions (code, name, field, dim_model_id, fact_key, dim_key, description, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
  insDim.run('region', '大区', 'region', null, null, null, '销售大区：华南/华东/华中/华北/西南/西北/东北');
  insDim.run('province', '省份', 'province', null, null, null, '省级行政区');
  insDim.run('channel', '渠道', 'channel', null, null, null, '销售渠道：传统流通/现代商超/餐饮/电商/特通');
  insDim.run('product', '产品', 'product', null, null, null, '产品 SKU');
  insDim.run('category', '品类', 'category', null, null, null, '产品品类');
  insDim.run('dealer_id', '经销商', 'dealer_id', null, null, null, '经销商编码');
  const dimLevel = insDim.run('dealer_level', '经销商等级', 'dealer_level', mDealer, 'dealer_id', 'dealer_id', '来自经销商维度表（表关联引用）：钻石/金牌/银牌/普通').lastInsertRowid as number;

  // 业务限定（常用过滤模板，可插入过滤条件树）
  const insQ = db.prepare('INSERT INTO qualifiers (code, name, field, operator, value, description) VALUES (?, ?, ?, ?, ?, ?)');
  insQ.run('q_ms', '现代商超渠道', 'channel', '=', '现代商超', '限定渠道为现代商超');
  insQ.run('q_ec', '电商渠道', 'channel', '=', '电商', '限定渠道为电商');
  insQ.run('q_ct', '餐饮渠道', 'channel', '=', '餐饮', '限定渠道为餐饮');
  insQ.run('q_ny', '能量饮料', 'category', '=', '能量饮料', '限定品类为能量饮料');
  insQ.run('q_south', '华南大区', 'region', '=', '华南', '限定大区为华南');

  // 指标
  const allDims = JSON.stringify(['region', 'province', 'channel', 'product', 'category', 'dealer_id']);
  const stockDims = JSON.stringify(['region', 'dealer_id']);
  const insM = db.prepare(`INSERT INTO metrics
    (code, name, alias, type, semantic_type, catalog_id, model_id, agg, measure_expr, parent_metric_id, time_window_id, filter_tree, formula, unit, decimals, description, owner, visibility, status, dimension_codes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const atomic = (code: string, name: string, alias: string, semantic: string, cat: number, model: number, agg: string, expr: string, unit: string, dec: number, desc: string, dims = allDims, vis = 'public') =>
    insM.run(code, name, alias, 'atomic', semantic, cat, model, agg, expr, null, null, null, null, unit, dec, desc, '张数据', vis, 'published', dims, now, now).lastInsertRowid as number;

  const xse = atomic('xse', '销售额', '销售金额,营收,GMV,销售收入', 'flow', overall, mSales, 'SUM', 'amount', '元', 0, '统计周期内所有已成交订单的含税销售金额之和。');
  const xl = atomic('xl', '销量', '销售量,销售箱数', 'flow', overall, mSales, 'SUM', 'quantity', '箱', 0, '统计周期内所有已成交订单的销售数量（箱）之和。');
  const cb = atomic('cb', '销售成本', '成本', 'flow', financeDomain, mSales, 'SUM', 'cost', '元', 0, '统计周期内已成交订单对应的产品成本之和。', allDims, 'restricted');
  const dds = atomic('dds', '订单数', '订单量,成交单数', 'flow', overall, mSales, 'COUNT', 'id', '单', 0, '统计周期内的订单记录条数。');
  const ml = atomic('ml', '毛利', '毛利润,毛利额', 'flow', financeDomain, mSales, 'EXPR', 'SUM(amount) - SUM(cost)', '元', 0, '毛利 = 销售额 - 销售成本。');
  const jxs = atomic('jxs', '活跃经销商数', '经销商数量,经销商', 'flow', channelDomain, mSales, 'COUNT_DISTINCT', 'dealer_id', '家', 0, '统计周期内有成交记录的经销商去重数量。');
  atomic('wds', '动销终端数', '终端数,网点数,终端网点', 'flow', channelDomain, mSales, 'COUNT_DISTINCT', 'terminal_id', '个', 0, '统计周期内有成交记录的终端网点去重数量。');
  // 存量型原子指标（库存快照表）
  const kc = atomic('kc', '渠道库存量', '库存,库存量,渠道库存', 'stock', supplyDomain, mStock, 'SUM', 'stock_boxes', '箱', 0, '存量型指标：经销商渠道库存合计，取基准日快照值。', stockDims);
  atomic('yszk', '应收账款', '应收,应收款', 'stock', financeDomain, mStock, 'SUM', 'receivable', '元', 0, '存量型指标：经销商应收账款余额，取基准日快照值。', stockDims, 'restricted');

  const derived = (code: string, name: string, alias: string, cat: number, parent: number, windowId: number, filterTree: object | null, desc: string, status = 'published', dims = allDims) =>
    insM.run(code, name, alias, 'derived', 'flow', cat, null, null, null, parent, windowId, filterTree ? JSON.stringify(filterTree) : null, null, '', 0, desc, '张数据', 'public', status, dims, now, now).lastInsertRowid as number;

  const cond = (field: string, operator: string, value?: string, dimension_id?: number) => ({ field, operator, value, dimension_id });
  const AND = (...children: object[]) => ({ logic: 'AND', children });

  derived('xse_7d', '近7天销售额', '最近一周销售额,周销售额', overall, xse, wLast7, null, '最近 7 个自然日的销售额合计（滚动窗口）。');
  derived('xse_30d', '近30天销售额', '最近一个月销售额', overall, xse, wLast30, null, '最近 30 个自然日的销售额合计（滚动窗口）。');
  derived('xse_mtd', '当月销售额', '本月销售额,月累计销售额', overall, xse, wMtd, null, '本自然月 1 日至基准日的销售额累计（MTD）。');
  derived('xse_qtd', '季累计销售额', '本季销售额,QTD销售额', overall, xse, wQtd, null, '当季首日至基准日的销售额累计（QTD）。');
  derived('xse_ytd', '年累计销售额', '今年销售额,YTD销售额', overall, xse, wYtd, null, '本自然年 1 月 1 日至基准日的销售额累计（YTD）。');
  const xseMs = derived('xse_ms', '现代商超销售额', '商超销售额,KA销售额', channelPerf, xse, wNatural, AND(cond('channel', '=', '现代商超')), '现代商超渠道的销售额（过滤条件：渠道=现代商超）。');
  derived('xse_ec', '电商销售额', '线上销售额,电商渠道销售额', channelPerf, xse, wNatural, AND(cond('channel', '=', '电商')), '电商渠道的销售额（过滤条件：渠道=电商）。');
  derived('xse_ct', '餐饮渠道销售额', '餐饮销售额', channelPerf, xse, wNatural, AND(cond('channel', '=', '餐饮')), '餐饮渠道的销售额（过滤条件：渠道=餐饮）。');
  derived('xl_ny', '能量饮料销量', '特饮销量,能量饮料销售量', productDomain, xl, wNatural, AND(cond('category', '=', '能量饮料')), '能量饮料品类（东鹏特饮系列）的销量。');
  derived('xl_ytd', '年累计销量', '今年销量', overall, xl, wYtd, null, '本自然年 1 月 1 日至基准日的销量累计。');
  // 链式派生：基于派生指标再派生
  derived('xse_ms_mtd', '现代商超当月销售额', '商超月销', channelPerf, xseMs, wMtd, null, '链式派生：现代商超销售额 + 月累计窗口。');
  // 表关联引用：过滤条件使用维度表字段
  derived('xse_core', '核心经销商销售额', '核心客户销售额', channelDomain, xse, wNatural, AND(cond('dealer_level', 'in', '钻石,金牌', dimLevel)), '通过经销商维度表关联过滤：仅统计钻石/金牌等级经销商的销售额（表关联引用）。');
  // 复合过滤树演示（AND + OR 嵌套）
  derived('xse_south_kaec', '华南KA电商销售额', '', channelPerf, xse, wNatural, {
    logic: 'AND',
    children: [cond('region', '=', '华南'), { logic: 'OR', children: [cond('channel', '=', '现代商超'), cond('channel', '=', '电商')] }],
  }, 'AND/OR 嵌套过滤演示：华南大区且（现代商超或电商渠道）。');
  // 存量型派生：滚动12个月平均库存（月末均值）
  insM.run('kc_r12', '滚动12月平均库存', '年均库存', 'derived', 'stock', supplyDomain, null, null, null, kc, wR12, null, null, '箱', 0, '存量型 + 滚动窗口：过去12个月各月末库存快照的平均值。', '张数据', 'public', 'published', stockDims, now, now);

  const composite = (code: string, name: string, alias: string, cat: number, formula: string, windowId: number | null, unit: string, dec: number, desc: string) =>
    insM.run(code, name, alias, 'composite', 'flow', cat, null, null, null, null, windowId, null, formula, unit, dec, desc, '张数据', 'public', 'published', allDims, now, now);

  composite('mll', '毛利率', '毛利率水平,利润率', financeDomain, 'ml / xse * 100', null, '%', 2, '毛利率 = 毛利 / 销售额 × 100%。分母为0时返回0。');
  composite('ddje', '单均金额', '平均订单金额,客单价', overall, 'xse / dds', null, '元', 2, '单均金额 = 销售额 / 订单数。');
  composite('jxs_avg', '经销商均销', '经销商平均销售额,单商均销', channelDomain, 'xse / jxs', null, '元', 0, '经销商均销 = 销售额 / 活跃经销商数。');
  // 嵌套衍生演示：引用衍生指标 mll
  composite('mll_gap', '毛利率目标差', '毛利率缺口', financeDomain, 'mll - 35', null, '%', 2, '嵌套衍生演示：毛利率 - 目标值35%（引用衍生指标 mll，递归展开计算）。');
  // 存量参与的衍生：库存周转天数 ≈ 库存 / 近30天日均销量
  composite('kc_turn', '库存可售天数', '库存周转天数', supplyDomain, 'kc / (xl / 30)', wLast30, '天', 1, '库存可售天数 = 当前渠道库存 / 近30天日均销量。含 Stock 引用，语义类型自动推断为 Stock。');
  db.prepare("UPDATE metrics SET semantic_type = 'stock' WHERE code = 'kc_turn'").run();

  // 预警规则
  const insRule = db.prepare('INSERT INTO alert_rules (metric_id, name, condition, threshold, enabled) VALUES (?, ?, ?, ?, 1)');
  const xse7dId = (db.prepare("SELECT id FROM metrics WHERE code = 'xse_7d'").get() as { id: number }).id;
  const mllId = (db.prepare("SELECT id FROM metrics WHERE code = 'mll'").get() as { id: number }).id;
  insRule.run(xse7dId, '近7天销售额同比下滑超10%预警', 'yoy_down', 10);
  insRule.run(mllId, '毛利率低于40%预警', 'lt', 40);

  // API Key
  db.prepare('INSERT INTO api_keys (name, key, enabled, created_at) VALUES (?, ?, 1, ?)').run('演示应用', 'dpk_demo_1234567890abcdef', now);

  // 演示推送配置（指向内置 mock webhook，可直接体验推送闭环）
  const lastMonth = (() => {
    const d = new Date();
    d.setDate(0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();
  db.prepare(
    `INSERT INTO push_configs (code, name, description, metric_codes, base_month, webhook_url, record_mapping, field_mapping, trigger_type, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', 1)`
  ).run(
    'push_monthly',
    '月度经营数据推送',
    '将核心指标实例推送至企业微信智能表格（演示指向内置 Mock Webhook）',
    JSON.stringify(['xse', 'xl', 'mll', 'kc']),
    lastMonth,
    'http://localhost:3100/api/mock/webhook',
    JSON.stringify({ xse: 'rec_xse', xl: 'rec_xl', mll: 'rec_mll', kc: 'rec_kc' }),
    JSON.stringify({ mtd: 'fld_mtd', qtd: 'fld_qtd', ytd: 'fld_ytd' })
  );

  // 数仓演示数据
  seedWarehouse(db);
}
