import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';
import { getMetricById } from '@/lib/engine';

// 审批列表：admin 看全部，其他人看自己发起的
export async function GET() {
  return handler(() => {
    const user = requireUser();
    const db = getDb();
    const sql = `SELECT a.*, m.name AS metric_name, m.code AS metric_code, u.name AS applicant_name
                 FROM approvals a
                 JOIN metrics m ON m.id = a.metric_id
                 JOIN users u ON u.id = a.applicant_id
                 ${user.role === 'admin' ? '' : 'WHERE a.applicant_id = ?'}
                 ORDER BY a.id DESC`;
    const rows = user.role === 'admin' ? db.prepare(sql).all() : db.prepare(sql).all(user.id);
    return ok(rows);
  });
}

// 发起权限申请（受限指标）
export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireUser();
    const { metric_id, reason } = await req.json();
    const metric = getMetricById(Number(metric_id));
    if (!metric) return fail('指标不存在');
    if (metric.visibility !== 'restricted') return fail('该指标为公开指标，无需申请权限');
    const db = getDb();
    const dup = db
      .prepare("SELECT 1 FROM approvals WHERE type = 'access' AND metric_id = ? AND applicant_id = ? AND status = 'pending'")
      .get(metric.id, user.id);
    if (dup) return fail('您已提交过申请，请等待审批');
    db.prepare("INSERT INTO approvals (type, metric_id, applicant_id, reason, status, created_at) VALUES ('access', ?, ?, ?, 'pending', ?)").run(
      metric.id,
      user.id,
      reason || '',
      new Date().toISOString()
    );
    return ok();
  });
}
