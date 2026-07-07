import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { getDataset, deleteDataset } from '@/lib/datasets';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireUser();
    return ok(getDataset(Number(params.id)));
  });
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const ds = getDataset(Number(params.id));
    const body = await req.json();
    getDb()
      .prepare(
        `UPDATE datasets SET name = ?, theme = ?, description = ?, metrics = ?, dimensions = ?, grain = ?, filters = ?, range_days = ?, schedule_cycle = ?, schedule_time = ?, schedule_day = ? WHERE id = ?`
      )
      .run(
        body.name ?? ds.name,
        body.theme ?? ds.theme,
        body.description ?? ds.description,
        JSON.stringify(body.metrics ?? ds.metrics),
        JSON.stringify(body.dimensions ?? ds.dimensions),
        body.grain ?? ds.grain,
        JSON.stringify(body.filters ?? ds.filters),
        body.range_days ?? ds.range_days,
        body.schedule_cycle ?? ds.schedule_cycle,
        body.schedule_time ?? ds.schedule_time,
        body.schedule_day !== undefined ? body.schedule_day : ds.schedule_day,
        ds.id
      );
    // 调度配置变更同步到任务
    getDb()
      .prepare("UPDATE schedule_tasks SET cycle = ?, time = ?, day = ? WHERE type = 'dataset' AND target_id = ? AND deleted = 0")
      .run(body.schedule_cycle ?? ds.schedule_cycle, body.schedule_time ?? ds.schedule_time, body.schedule_day !== undefined ? body.schedule_day : ds.schedule_day, ds.id);
    return ok();
  });
}

// 软删除，同时停止调度任务（R5.1.3 / F5.1.10）
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    deleteDataset(Number(params.id));
    return ok();
  });
}
