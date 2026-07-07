// 数据源适配层：统一 SQL 执行 / 表结构探测 / 方言差异
// builtin = 内置 SQLite 演示数仓；postgres = 远程 PostgreSQL（需求硬性约束 C1.1 的生产形态）
import { Pool } from 'pg';
import { getDb } from './db';
import { decrypt } from './crypto';
import type { Datasource, ModelField } from './types';

export type Dialect = 'sqlite' | 'postgres';

export interface DataAdapter {
  dialect: Dialect;
  query(sql: string, params?: any[]): Promise<any[]>;
  introspect(table: string): Promise<ModelField[]>;
  listTables(): Promise<string[]>;
  test(): Promise<void>;
}

const QUERY_TIMEOUT_MS = 30000; // 需求 F2.1.6 / S4：查询超时 30 秒

const NUMERIC_TYPES = /int|real|numeric|decimal|double|float|money/i;

export function isAggregatable(dataType: string): boolean {
  return NUMERIC_TYPES.test(dataType);
}

// 仅允许查询语句（需求 F2.1.4 / S3）
export function assertReadonlySql(sql: string): void {
  const s = sql.trim().toUpperCase();
  if (!s.startsWith('SELECT') && !s.startsWith('WITH')) throw new Error('仅允许执行查询语句');
  if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT)\b/.test(s.replace(/'[^']*'/g, ''))) {
    throw new Error('查询语句包含禁止的写操作关键字');
  }
}

// ---------- 内置 SQLite ----------

class BuiltinAdapter implements DataAdapter {
  dialect: Dialect = 'sqlite';

  async query(sql: string, params: any[] = []): Promise<any[]> {
    assertReadonlySql(sql);
    return getDb().prepare(sql).all(...params) as any[];
  }

  async introspect(table: string): Promise<ModelField[]> {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table)) throw new Error('非法表名');
    const cols = getDb().prepare(`PRAGMA table_info(${table})`).all() as any[];
    if (cols.length === 0) throw new Error(`表不存在：${table}`);
    return cols.map((c) => ({
      name: c.name,
      label: c.name,
      dataType: String(c.type || 'TEXT').toUpperCase(),
      aggregatable: isAggregatable(String(c.type || '')),
    }));
  }

  async listTables(): Promise<string[]> {
    const rows = getDb().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dw_%'").all() as any[];
    return rows.map((r) => r.name);
  }

  async test(): Promise<void> {
    getDb().prepare('SELECT 1').get();
  }
}

// ---------- PostgreSQL ----------

const pgPools = new Map<number, Pool>();

function getPool(ds: Datasource): Pool {
  let pool = pgPools.get(ds.id);
  if (!pool) {
    pool = new Pool({
      host: ds.host || 'localhost',
      port: ds.port || 5432,
      user: ds.username || 'postgres',
      password: ds.password_enc ? decrypt(ds.password_enc) : '',
      database: ds.database || 'postgres',
      max: 5,
      connectionTimeoutMillis: 5000,
      statement_timeout: QUERY_TIMEOUT_MS,
    });
    pgPools.set(ds.id, pool);
  }
  return pool;
}

export function invalidatePool(dsId: number) {
  const pool = pgPools.get(dsId);
  if (pool) {
    pool.end().catch(() => {});
    pgPools.delete(dsId);
  }
}

// '?' 占位符转换为 $1..$n
function toPgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

class PostgresAdapter implements DataAdapter {
  dialect: Dialect = 'postgres';
  constructor(private ds: Datasource) {}

  async query(sql: string, params: any[] = []): Promise<any[]> {
    assertReadonlySql(sql);
    const res = await getPool(this.ds).query(toPgPlaceholders(sql), params);
    return res.rows;
  }

  async introspect(table: string): Promise<ModelField[]> {
    const res = await getPool(this.ds).query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
      [table]
    );
    if (res.rows.length === 0) throw new Error(`表不存在：${table}`);
    return res.rows.map((c: any) => ({
      name: c.column_name,
      label: c.column_name,
      dataType: String(c.data_type).toUpperCase(),
      aggregatable: isAggregatable(String(c.data_type)),
    }));
  }

  async listTables(): Promise<string[]> {
    const res = await getPool(this.ds).query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
    );
    return res.rows.map((r: any) => r.table_name);
  }

  async test(): Promise<void> {
    await getPool(this.ds).query('SELECT 1');
  }
}

// ---------- 工厂与方言工具 ----------

export function rowToDatasource(row: any): Datasource {
  return row as Datasource;
}

export function getDatasource(id: number): Datasource {
  const row = getDb().prepare('SELECT * FROM datasources WHERE id = ? AND deleted = 0').get(id);
  if (!row) throw new Error(`数据源不存在：${id}`);
  return rowToDatasource(row);
}

export function getAdapter(ds: Datasource): DataAdapter {
  if (ds.type === 'postgres') return new PostgresAdapter(ds);
  return new BuiltinAdapter();
}

export function getAdapterById(dsId: number): DataAdapter {
  return getAdapter(getDatasource(dsId));
}

// 时间分桶表达式（按方言）
export function timeBucketExpr(dialect: Dialect, field: string, grain: string): string {
  if (dialect === 'postgres') {
    switch (grain) {
      case 'day':
        return `to_char(${field}, 'YYYY-MM-DD')`;
      case 'week':
        return `to_char(${field}, 'IYYY-"W"IW')`;
      case 'month':
        return `to_char(${field}, 'YYYY-MM')`;
      case 'year':
        return `to_char(${field}, 'YYYY')`;
    }
  } else {
    switch (grain) {
      case 'day':
        return field;
      case 'week':
        return `strftime('%Y-W%W', ${field})`;
      case 'month':
        return `substr(${field}, 1, 7)`;
      case 'year':
        return `substr(${field}, 1, 4)`;
    }
  }
  throw new Error(`不支持的时间粒度：${grain}`);
}

// 日期参数占位（PG 需显式 cast）
export function dateParam(dialect: Dialect): string {
  return dialect === 'postgres' ? '?::date' : '?';
}
