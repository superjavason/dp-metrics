import { getDb } from '@/lib/db';
import { ok, handler, requireUser } from '@/lib/api-helpers';

// 调度任务列表（含最近运行记录）
export async function GET() {
  return handler(() => {
    requireUser();
    const tasks = getDb().prepare('SELECT * FROM schedule_tasks WHERE deleted = 0 ORDER BY id DESC').all() as any[];
    const runs = getDb().prepare('SELECT * FROM task_runs ORDER BY id DESC LIMIT 100').all() as any[];
    return ok({ tasks, runs });
  });
}
