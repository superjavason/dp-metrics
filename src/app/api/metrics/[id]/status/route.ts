import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';
import { getMetricById } from '@/lib/engine';

// 管理员直接变更状态（下线/恢复草稿）
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin');
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    const { status } = await req.json();
    if (!['offline', 'draft', 'published'].includes(status)) return fail('非法状态');
    getDb().prepare('UPDATE metrics SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), metric.id);
    return ok();
  });
}
