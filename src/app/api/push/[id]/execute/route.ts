import { NextRequest } from 'next/server';
import { ok, handler, requireRole } from '@/lib/api-helpers';
import { executePush } from '@/lib/push';

// 手动推送（F6.1.4）：可指定基准月份
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { base_month } = await req.json().catch(() => ({}));
    const result = await executePush(Number(params.id), base_month, 'manual');
    return ok(result);
  });
}
