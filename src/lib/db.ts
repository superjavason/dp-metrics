import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { seed } from './seed';

let db: Database.Database | null = null;

// schema 版本：升级时旧库自动备份重建（演示环境策略）
const SCHEMA_VERSION = 2;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER,
  sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS datasources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'postgres',
  host TEXT,
  port INTEGER,
  username TEXT,
  password_enc TEXT,
  database TEXT,
  description TEXT DEFAULT '',
  enabled INTEGER DEFAULT 1,
  deleted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  datasource_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  table_name TEXT NOT NULL,
  time_field TEXT NOT NULL DEFAULT '',
  description TEXT DEFAULT '',
  fields TEXT NOT NULL,
  enabled INTEGER DEFAULT 1,
  deleted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS dimensions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  field TEXT NOT NULL,
  dim_model_id INTEGER,
  fact_key TEXT,
  dim_key TEXT,
  description TEXT DEFAULT '',
  enabled INTEGER DEFAULT 1,
  deleted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS qualifiers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  field TEXT NOT NULL,
  operator TEXT NOT NULL,
  value TEXT NOT NULL,
  description TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS time_windows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  wtype TEXT NOT NULL,
  n INTEGER,
  custom_rule TEXT,
  description TEXT DEFAULT '',
  builtin INTEGER DEFAULT 0,
  enabled INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  alias TEXT DEFAULT '',
  type TEXT NOT NULL,
  semantic_type TEXT NOT NULL DEFAULT 'flow',
  catalog_id INTEGER,
  model_id INTEGER,
  agg TEXT,
  measure_expr TEXT,
  parent_metric_id INTEGER,
  time_window_id INTEGER,
  filter_tree TEXT,
  formula TEXT,
  custom_sql TEXT,
  manual_adjusted INTEGER DEFAULT 0,
  unit TEXT DEFAULT '',
  decimals INTEGER DEFAULT 2,
  description TEXT DEFAULT '',
  owner TEXT DEFAULT '',
  visibility TEXT DEFAULT 'public',
  status TEXT DEFAULT 'draft',
  dimension_codes TEXT DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS metric_instances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  metric_id INTEGER NOT NULL,
  base_month TEXT NOT NULL,
  mtd REAL,
  qtd REAL,
  ytd REAL,
  computed_at TEXT NOT NULL,
  UNIQUE(metric_id, base_month)
);
CREATE TABLE IF NOT EXISTS datasets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  theme TEXT DEFAULT '',
  description TEXT DEFAULT '',
  metrics TEXT NOT NULL DEFAULT '[]',
  dimensions TEXT NOT NULL DEFAULT '[]',
  grain TEXT DEFAULT 'month',
  filters TEXT DEFAULT '[]',
  range_days INTEGER DEFAULT 365,
  schedule_cycle TEXT DEFAULT 'day',
  schedule_time TEXT DEFAULT '08:00',
  schedule_day INTEGER,
  published INTEGER DEFAULT 0,
  result_table TEXT,
  owner TEXT DEFAULT '',
  last_run_at TEXT,
  deleted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS schedule_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  cycle TEXT NOT NULL,
  time TEXT NOT NULL,
  day INTEGER,
  enabled INTEGER DEFAULT 1,
  paused INTEGER DEFAULT 0,
  last_run_at TEXT,
  deleted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS task_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER,
  task_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  message TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS push_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  metric_codes TEXT NOT NULL DEFAULT '[]',
  base_month TEXT NOT NULL,
  webhook_url TEXT NOT NULL,
  record_mapping TEXT NOT NULL DEFAULT '{}',
  field_mapping TEXT NOT NULL DEFAULT '{}',
  trigger_type TEXT DEFAULT 'manual',
  enabled INTEGER DEFAULT 1,
  deleted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS push_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  config_id INTEGER NOT NULL,
  base_month TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER DEFAULT 1,
  message TEXT DEFAULT '',
  payload TEXT DEFAULT '',
  pushed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mock_webhook_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL,
  metric_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, metric_id)
);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  metric_id INTEGER NOT NULL,
  applicant_id INTEGER NOT NULL,
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  approver_id INTEGER,
  comment TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE TABLE IF NOT EXISTS permissions (
  user_id INTEGER NOT NULL,
  metric_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, metric_id)
);
CREATE TABLE IF NOT EXISTS alert_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  metric_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  condition TEXT NOT NULL,
  threshold REAL NOT NULL,
  enabled INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS alert_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL,
  metric_id INTEGER NOT NULL,
  value REAL NOT NULL,
  message TEXT NOT NULL,
  level TEXT DEFAULT 'warning',
  triggered_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  key TEXT UNIQUE NOT NULL,
  enabled INTEGER DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dw_sales_order (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_date TEXT NOT NULL,
  region TEXT NOT NULL,
  province TEXT NOT NULL,
  channel TEXT NOT NULL,
  product TEXT NOT NULL,
  category TEXT NOT NULL,
  dealer_id TEXT NOT NULL,
  terminal_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount REAL NOT NULL,
  cost REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dw_date ON dw_sales_order(order_date);
CREATE TABLE IF NOT EXISTS dw_dealer_stock (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_date TEXT NOT NULL,
  region TEXT NOT NULL,
  dealer_id TEXT NOT NULL,
  stock_boxes INTEGER NOT NULL,
  receivable REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stock_date ON dw_dealer_stock(snapshot_date);
CREATE TABLE IF NOT EXISTS dim_dealer (
  dealer_id TEXT PRIMARY KEY,
  dealer_name TEXT NOT NULL,
  dealer_level TEXT NOT NULL,
  region TEXT NOT NULL,
  cooperate_since TEXT NOT NULL
);
`;

export function getDb(): Database.Database {
  if (db) return db;
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = process.env.DP_METRICS_DB || path.join(dataDir, 'dp-metrics.db');

  // 旧版本库自动备份并重建
  if (fs.existsSync(dbPath)) {
    const probe = new Database(dbPath);
    const version = probe.pragma('user_version', { simple: true }) as number;
    probe.close();
    if (version !== SCHEMA_VERSION) {
      fs.renameSync(dbPath, `${dbPath}.v${version}.bak`);
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
      }
    }
  }

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  db.pragma(`user_version = ${SCHEMA_VERSION}`);
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  if (row.c === 0) {
    seed(db);
  }
  return db;
}
