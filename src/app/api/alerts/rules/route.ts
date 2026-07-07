import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb()
      .prepare('SELECT r.*, m.name AS metric_name, m.code AS metric_code, m.unit FROM alert_rules r JOIN metrics m ON m.id = r.metric_id ORDER BY r.id DESC')
      .all();
    return ok(rows);
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { metric_id, name, condition, threshold } = await req.json();
    if (!metric_id || !name || !condition || threshold === undefined) return fail('请完整填写预警规则');
    if (!['gt', 'lt', 'yoy_up', 'yoy_down'].includes(condition)) return fail('不支持的预警条件');
    const r = getDb()
      .prepare('INSERT INTO alert_rules (metric_id, name, condition, threshold, enabled) VALUES (?, ?, ?, ?, 1)')
      .run(metric_id, name, condition, Number(threshold));
    return ok({ id: r.lastInsertRowid });
  });
}
