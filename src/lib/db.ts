import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { seed } from './seed';

let db: Database.Database | null = null;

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
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT DEFAULT 'connected'
);
CREATE TABLE IF NOT EXISTS models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  datasource_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  table_name TEXT NOT NULL,
  description TEXT DEFAULT '',
  fields TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dimensions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  field TEXT NOT NULL,
  description TEXT DEFAULT ''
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
CREATE TABLE IF NOT EXISTS metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  alias TEXT DEFAULT '',
  type TEXT NOT NULL,
  catalog_id INTEGER,
  model_id INTEGER,
  agg TEXT,
  measure_expr TEXT,
  parent_metric_id INTEGER,
  time_period TEXT DEFAULT 'natural',
  qualifier_ids TEXT DEFAULT '[]',
  formula TEXT,
  unit TEXT DEFAULT '',
  decimals INTEGER DEFAULT 0,
  description TEXT DEFAULT '',
  owner TEXT DEFAULT '',
  visibility TEXT DEFAULT 'public',
  status TEXT DEFAULT 'draft',
  dimension_codes TEXT DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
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
`;

export function getDb(): Database.Database {
  if (db) return db;
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = process.env.DP_METRICS_DB || path.join(dataDir, 'dp-metrics.db');
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  if (row.c === 0) {
    seed(db);
  }
  return db;
}
