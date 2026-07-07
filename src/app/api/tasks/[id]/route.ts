import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

// 调度任务暂停/恢复/启停（R5.1.2）
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const task = getDb().prepare('SELECT * FROM schedule_tasks WHERE id = ? AND deleted = 0').get(Number(params.id)) as any;
    if (!task) return fail('调度任务不存在', 404);
    const body = await req.json();
    getDb()
      .prepare('UPDATE schedule_tasks SET paused = ?, enabled = ?, cycle = ?, time = ?, day = ? WHERE id = ?')
      .run(
        body.paused === undefined ? task.paused : body.paused ? 1 : 0,
        body.enabled === undefined ? task.enabled : body.enabled ? 1 : 0,
        body.cycle ?? task.cycle,
        body.time ?? task.time,
        body.day !== undefined ? body.day : task.day,
        task.id
      );
    return ok();
  });
}
