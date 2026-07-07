// 进程内调度器：每30秒扫描到期任务（日/周/月 + 执行时间），执行数据集更新或定时推送
// 通过 globalThis 单例防止热重载重复启动
import { getDb } from './db';
import { refreshDataset } from './datasets';

declare global {
  // eslint-disable-next-line no-var
  var __dpScheduler: NodeJS.Timeout | undefined;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

// 任务在当前时刻是否到期（当天未跑过 + 时间已到 + 周期匹配）
export function isDue(task: { cycle: string; time: string; day: number | null; last_run_at: string | null }, now: Date): boolean {
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (task.last_run_at && task.last_run_at.slice(0, 10) === today) return false; // 当天已执行
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (hhmm < (task.time || '08:00')) return false;
  if (task.cycle === 'week') {
    const dow = now.getDay() === 0 ? 7 : now.getDay();
    if (dow !== (task.day || 1)) return false;
  } else if (task.cycle === 'month') {
    if (now.getDate() !== (task.day || 1)) return false;
  }
  return true;
}

async function runTask(task: any) {
  const db = getDb();
  const startedAt = new Date().toISOString();
  const runId = db
    .prepare("INSERT INTO task_runs (task_id, task_type, target_id, started_at, status, message) VALUES (?, ?, ?, ?, 'running', '')")
    .run(task.id, task.type, task.target_id, startedAt).lastInsertRowid as number;
  try {
    let message = '';
    if (task.type === 'dataset') {
      const res = await refreshDataset(task.target_id);
      message = `数据集更新成功：${res.rows} 行 → ${res.table}`;
    } else if (task.type === 'push') {
      const { executePush } = await import('./push');
      const res = await executePush(task.target_id, undefined, 'scheduled');
      message = res.message;
    }
    db.prepare("UPDATE task_runs SET status = 'success', finished_at = ?, message = ? WHERE id = ?").run(new Date().toISOString(), message, runId);
  } catch (e) {
    db.prepare("UPDATE task_runs SET status = 'failed', finished_at = ?, message = ? WHERE id = ?").run(new Date().toISOString(), (e as Error).message, runId);
  }
  db.prepare('UPDATE schedule_tasks SET last_run_at = ? WHERE id = ?').run(new Date().toISOString(), task.id);
}

export async function tick(now = new Date()): Promise<number> {
  const db = getDb();
  const tasks = db.prepare('SELECT * FROM schedule_tasks WHERE enabled = 1 AND paused = 0 AND deleted = 0').all() as any[];
  let ran = 0;
  for (const task of tasks) {
    if (isDue(task, now)) {
      await runTask(task);
      ran++;
    }
  }
  return ran;
}

export function startScheduler() {
  if (globalThis.__dpScheduler) return;
  globalThis.__dpScheduler = setInterval(() => {
    tick().catch((e) => console.error('[scheduler]', e.message));
  }, 30000);
  console.log('[scheduler] 调度器已启动（30s 扫描间隔）');
}
