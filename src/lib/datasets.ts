// 主题数据集（需求 2.5）：指标 × 维度组合 → 自动生成查询 → 发布为结果表 → 调度更新（全量覆盖）
import { getDb } from './db';
import { queryMetrics, getMetricByCode } from './engine';
import { addDays, fmtDate } from './windows';
import type { Dataset } from './types';

export function rowToDataset(row: any): Dataset {
  return {
    ...row,
    metrics: JSON.parse(row.metrics || '[]'),
    dimensions: JSON.parse(row.dimensions || '[]'),
    filters: JSON.parse(row.filters || '[]'),
  };
}

export function getDataset(id: number): Dataset {
  const row = getDb().prepare('SELECT * FROM datasets WHERE id = ? AND deleted = 0').get(id);
  if (!row) throw new Error(`数据集不存在：${id}`);
  return rowToDataset(row);
}

function sanitizeIdent(code: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(code)) throw new Error(`非法编码：${code}`);
  return code;
}

// 生成数据集查询（预览与发布共用）
export async function runDatasetQuery(ds: Dataset, limit?: number) {
  const end = fmtDate(new Date(Date.now() - 86400000));
  const start = addDays(end, -(ds.range_days || 365) + 1);
  const result = await queryMetrics({
    codes: ds.metrics.map((m) => m.code),
    dimensions: ds.dimensions.map((d) => d.code),
    startDate: start,
    endDate: end,
    grain: ds.grain || 'month',
    filters: ds.filters,
    limit,
  });
  return result;
}

// 发布/更新数据集：全量覆盖写入结果表（R5.1.4）
export async function refreshDataset(id: number): Promise<{ rows: number; table: string }> {
  const ds = getDataset(id);
  for (const m of ds.metrics) {
    if (!getMetricByCode(m.code)) throw new Error(`数据集引用的指标不存在：${m.code}`);
  }
  const result = await runDatasetQuery(ds);
  const table = `ds_result_${sanitizeIdent(ds.code)}`;

  const db = getDb();
  const cols: { name: string; type: string; key: string }[] = [];
  for (const c of result.columns) {
    const name = c.key === '_time' ? 'time_bucket' : sanitizeIdent(c.key);
    cols.push({ name, type: c.isMetric ? 'REAL' : 'TEXT', key: c.key });
  }
  // 别名应用（列注释级演示：结果表列名用编码，别名保留在配置中）
  db.exec(`DROP TABLE IF EXISTS ${table}`);
  db.exec(`CREATE TABLE ${table} (${cols.map((c) => `${c.name} ${c.type}`).join(', ')}, updated_at TEXT)`);
  const ins = db.prepare(`INSERT INTO ${table} (${cols.map((c) => c.name).join(', ')}, updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?)`);
  const now = new Date().toISOString();
  const insertAll = db.transaction(() => {
    for (const row of result.rows) {
      ins.run(...cols.map((c) => row[c.key] ?? null), now);
    }
  });
  insertAll();

  db.prepare('UPDATE datasets SET result_table = ?, last_run_at = ?, published = 1 WHERE id = ?').run(table, now, id);
  return { rows: result.rows.length, table };
}

// 发布：生成结果表 + 自动创建调度任务（R5.1.1）
export async function publishDataset(id: number): Promise<{ rows: number; table: string; task_id: number }> {
  const ds = getDataset(id);
  const res = await refreshDataset(id);
  const db = getDb();
  const existing = db.prepare("SELECT id FROM schedule_tasks WHERE type = 'dataset' AND target_id = ? AND deleted = 0").get(id) as any;
  let taskId: number;
  if (existing) {
    db.prepare('UPDATE schedule_tasks SET cycle = ?, time = ?, day = ?, name = ? WHERE id = ?').run(
      ds.schedule_cycle, ds.schedule_time, ds.schedule_day, `${ds.name}更新任务`, existing.id
    );
    taskId = existing.id;
  } else {
    taskId = db
      .prepare("INSERT INTO schedule_tasks (name, type, target_id, cycle, time, day, enabled, paused) VALUES (?, 'dataset', ?, ?, ?, ?, 1, 0)")
      .run(`${ds.name}更新任务`, id, ds.schedule_cycle, ds.schedule_time, ds.schedule_day).lastInsertRowid as number;
  }
  return { ...res, task_id: taskId };
}

// 软删除数据集：同时停用调度任务（R5.1.3）
export function deleteDataset(id: number) {
  const db = getDb();
  db.prepare('UPDATE datasets SET deleted = 1 WHERE id = ?').run(id);
  db.prepare("UPDATE schedule_tasks SET deleted = 1, enabled = 0 WHERE type = 'dataset' AND target_id = ?").run(id);
}

export function getDatasetResult(id: number, limit = 200): { columns: string[]; rows: any[] } {
  const ds = getDataset(id);
  if (!ds.result_table) throw new Error('数据集尚未发布');
  const rows = getDb().prepare(`SELECT * FROM ${sanitizeIdent(ds.result_table)} LIMIT ?`).all(limit) as any[];
  return { columns: rows.length ? Object.keys(rows[0]) : [], rows };
}
