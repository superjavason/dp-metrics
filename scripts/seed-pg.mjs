// 初始化远程 PostgreSQL 演示数仓（需求约束 C1.1）
// 用法：node scripts/seed-pg.mjs [host] [port] [user] [password]
// 默认连接本机 dp-pg 容器（localhost:55432, postgres/postgres），创建 dp_dw 库并生成演示数据
import pg from 'pg';

const [host = 'localhost', port = '55432', user = 'postgres', password = 'postgres'] = process.argv.slice(2);
const DB = 'dp_dw';

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REGIONS = [
  { name: '华南', weight: 0.28, provinces: ['广东', '广西', '海南'] },
  { name: '华东', weight: 0.22, provinces: ['江苏', '浙江', '上海', '山东'] },
  { name: '华中', weight: 0.14, provinces: ['湖南', '湖北', '河南'] },
  { name: '华北', weight: 0.12, provinces: ['北京', '河北', '山西'] },
  { name: '西南', weight: 0.12, provinces: ['四川', '重庆', '云南'] },
  { name: '西北', weight: 0.06, provinces: ['陕西', '甘肃'] },
  { name: '东北', weight: 0.06, provinces: ['辽宁', '吉林', '黑龙江'] },
];
const CHANNELS = [
  { name: '传统流通', weight: 0.38 },
  { name: '现代商超', weight: 0.22 },
  { name: '餐饮', weight: 0.15 },
  { name: '电商', weight: 0.15 },
  { name: '特通', weight: 0.1 },
];
const PRODUCTS = [
  { name: '东鹏特饮500ml', category: '能量饮料', price: 96, weight: 0.4, costRate: 0.56 },
  { name: '东鹏特饮250ml', category: '能量饮料', price: 55, weight: 0.2, costRate: 0.58 },
  { name: '东鹏大咖', category: '咖啡饮料', price: 78, weight: 0.1, costRate: 0.62 },
  { name: '补水啦', category: '电解质饮料', price: 72, weight: 0.15, costRate: 0.6 },
  { name: '鹏友饮茶', category: '茶饮料', price: 60, weight: 0.08, costRate: 0.64 },
  { name: '由柑柠檬茶', category: '茶饮料', price: 65, weight: 0.07, costRate: 0.64 },
];
const MONTH_FACTOR = [0.8, 0.8, 0.9, 1.0, 1.1, 1.25, 1.35, 1.35, 1.15, 1.0, 0.9, 0.85];
const LEVELS = ['钻石', '金牌', '银牌', '普通'];

const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function main() {
  const admin = new pg.Client({ host, port: Number(port), user, password, database: 'postgres' });
  await admin.connect();
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB]);
  if (exists.rows.length === 0) {
    await admin.query(`CREATE DATABASE ${DB}`);
    console.log(`已创建数据库 ${DB}`);
  }
  await admin.end();

  const client = new pg.Client({ host, port: Number(port), user, password, database: DB });
  await client.connect();
  await client.query(`
    DROP TABLE IF EXISTS dw_sales_order;
    DROP TABLE IF EXISTS dw_dealer_stock;
    DROP TABLE IF EXISTS dim_dealer;
    CREATE TABLE dw_sales_order (
      id SERIAL PRIMARY KEY, order_date DATE NOT NULL, region TEXT NOT NULL, province TEXT NOT NULL,
      channel TEXT NOT NULL, product TEXT NOT NULL, category TEXT NOT NULL,
      dealer_id TEXT NOT NULL, terminal_id TEXT NOT NULL,
      quantity INTEGER NOT NULL, amount NUMERIC(14,2) NOT NULL, cost NUMERIC(14,2) NOT NULL
    );
    CREATE INDEX idx_pg_dw_date ON dw_sales_order(order_date);
    CREATE TABLE dw_dealer_stock (
      id SERIAL PRIMARY KEY, snapshot_date DATE NOT NULL, region TEXT NOT NULL,
      dealer_id TEXT NOT NULL, stock_boxes INTEGER NOT NULL, receivable NUMERIC(14,2) NOT NULL
    );
    CREATE INDEX idx_pg_stock_date ON dw_dealer_stock(snapshot_date);
    CREATE TABLE dim_dealer (
      dealer_id TEXT PRIMARY KEY, dealer_name TEXT NOT NULL, dealer_level TEXT NOT NULL,
      region TEXT NOT NULL, cooperate_since DATE NOT NULL
    );
  `);

  const rng = mulberry32(20260707);
  const end = new Date();
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setFullYear(start.getFullYear() - 2);
  const totalDays = Math.round((end - start) / 86400000);

  // 经销商维度
  const dealers = [];
  const dealerRows = [];
  for (const region of REGIONS) {
    for (let i = 1; i <= 8; i++) {
      const id = `D-${region.name}-${String(i).padStart(2, '0')}`;
      const level = LEVELS[Math.floor(rng() * 4)];
      dealers.push({ id, region: region.name });
      dealerRows.push(`('${id}', '${region.name}${['盛达', '恒通', '联华', '广源', '汇丰', '兴旺', '润泽', '嘉美'][i - 1]}商贸', '${level}', '${region.name}', '20${18 + Math.floor(rng() * 7)}-0${1 + Math.floor(rng() * 9)}-01')`);
    }
  }
  await client.query(`INSERT INTO dim_dealer VALUES ${dealerRows.join(',')}`);

  const stockState = new Map(dealers.map((d) => [d.id, 2000 + Math.floor(rng() * 3000)]));
  let orderBuf = [];
  let stockBuf = [];
  const flushOrders = async () => {
    if (orderBuf.length === 0) return;
    await client.query(`INSERT INTO dw_sales_order (order_date, region, province, channel, product, category, dealer_id, terminal_id, quantity, amount, cost) VALUES ${orderBuf.join(',')}`);
    orderBuf = [];
  };
  const flushStock = async () => {
    if (stockBuf.length === 0) return;
    await client.query(`INSERT INTO dw_dealer_stock (snapshot_date, region, dealer_id, stock_boxes, receivable) VALUES ${stockBuf.join(',')}`);
    stockBuf = [];
  };

  const cur = new Date(start);
  let dayIdx = 0;
  let total = 0;
  while (cur <= end) {
    const dateStr = fmt(cur);
    const seasonal = MONTH_FACTOR[cur.getMonth()];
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
          orderBuf.push(`('${dateStr}', '${region.name}', '${province}', '${channel.name}', '${product.name}', '${product.category}', '${dealer}', '${terminal}', ${qty}, ${amount}, ${cost})`);
          total++;
        }
      }
    }
    for (const d of dealers) {
      const prev = stockState.get(d.id);
      const next = Math.max(300, Math.round(prev + (rng() - 0.48) * 300 + seasonal * 20));
      stockState.set(d.id, next);
      stockBuf.push(`('${dateStr}', '${d.region}', '${d.id}', ${next}, ${Math.round(next * 90 * (0.5 + rng() * 0.3))})`);
    }
    if (orderBuf.length > 5000) await flushOrders();
    if (stockBuf.length > 5000) await flushStock();
    cur.setDate(cur.getDate() + 1);
    dayIdx++;
  }
  await flushOrders();
  await flushStock();

  const cnt = await client.query('SELECT COUNT(*) AS c FROM dw_sales_order');
  console.log(`PG 演示数仓初始化完成：dw_sales_order=${cnt.rows[0].c} 行，dw_dealer_stock/dim_dealer 已就绪（库：${DB} @ ${host}:${port}）`);
  await client.end();
}

main().catch((e) => {
  console.error('初始化失败：', e.message);
  process.exit(1);
});
