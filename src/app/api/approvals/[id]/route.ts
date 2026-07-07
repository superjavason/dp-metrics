import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

// 审批决策（仅 admin）
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    const user = requireRole('admin');
    const { action, comment } = await req.json();
    if (!['approve', 'reject'].includes(action)) return fail('非法操作');
    const db = getDb();
    const item = db.prepare('SELECT * FROM approvals WHERE id = ?').get(Number(params.id)) as any;
    if (!item) return fail('审批单不存在', 404);
    if (item.status !== 'pending') return fail('该审批单已处理');

    const now = new Date().toISOString();
    const status = action === 'approve' ? 'approved' : 'rejected';
    db.prepare('UPDATE approvals SET status = ?, approver_id = ?, comment = ?, decided_at = ? WHERE id = ?').run(
      status,
      user.id,
      comment || '',
      now,
      item.id
    );

    if (item.type === 'publish') {
      db.prepare('UPDATE metrics SET status = ?, updated_at = ? WHERE id = ?').run(
        action === 'approve' ? 'published' : 'draft',
        now,
        item.metric_id
      );
    } else if (item.type === 'access' && action === 'approve') {
      db.prepare('INSERT OR IGNORE INTO permissions (user_id, metric_id) VALUES (?, ?)').run(item.applicant_id, item.metric_id);
    }
    return ok();
  });
}
