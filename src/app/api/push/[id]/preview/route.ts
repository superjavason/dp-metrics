import { NextRequest } from 'next/server';
import { ok, handler, requireRole } from '@/lib/api-helpers';
import { getPushConfig, buildPushPayload } from '@/lib/push';

// 推送预览（F6.1.6）：查看将要推送的数据（实例缺失会先计算）
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { base_month } = await req.json().catch(() => ({}));
    const config = getPushConfig(Number(params.id));
    const result = await buildPushPayload(config, base_month || config.base_month);
    return ok(result);
  });
}
