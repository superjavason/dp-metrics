import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';
import { getPushConfig } from '@/lib/push';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const c = getPushConfig(Number(params.id));
    const body = await req.json();
    getDb()
      .prepare(
        'UPDATE push_configs SET name = ?, description = ?, metric_codes = ?, base_month = ?, webhook_url = ?, record_mapping = ?, field_mapping = ?, trigger_type = ?, enabled = ? WHERE id = ?'
      )
      .run(
        body.name ?? c.name,
        body.description ?? c.description,
        JSON.stringify(body.metric_codes ?? c.metric_codes),
        body.base_month ?? c.base_month,
        body.webhook_url ?? c.webhook_url,
        JSON.stringify(body.record_mapping ?? c.record_mapping),
        JSON.stringify(body.field_mapping ?? c.field_mapping),
        body.trigger_type ?? c.trigger_type,
        body.enabled === undefined ? c.enabled : body.enabled ? 1 : 0,
        c.id
      );
    return ok();
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const c = getDb().prepare('SELECT id FROM push_configs WHERE id = ? AND deleted = 0').get(id);
    if (!c) return fail('推送配置不存在', 404);
    getDb().prepare('UPDATE push_configs SET deleted = 1 WHERE id = ?').run(id);
    getDb().prepare("UPDATE schedule_tasks SET deleted = 1, enabled = 0 WHERE type = 'push' AND target_id = ?").run(id);
    return ok();
  });
}
