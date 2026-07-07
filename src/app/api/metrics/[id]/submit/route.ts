import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';
import { getMetricById } from '@/lib/engine';

// 提交发布审批
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    const user = requireRole('admin', 'developer');
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    if (metric.status !== 'draft' && metric.status !== 'offline') return fail('仅草稿或已下线指标可提交发布');
    const { reason } = await req.json().catch(() => ({ reason: '' }));
    const db = getDb();
    db.prepare('UPDATE metrics SET status = ?, updated_at = ? WHERE id = ?').run('pending', new Date().toISOString(), metric.id);
    db.prepare("INSERT INTO approvals (type, metric_id, applicant_id, reason, status, created_at) VALUES ('publish', ?, ?, ?, 'pending', ?)").run(
      metric.id,
      user.id,
      reason || `申请发布指标「${metric.name}」`,
      new Date().toISOString()
    );
    return ok();
  });
}
