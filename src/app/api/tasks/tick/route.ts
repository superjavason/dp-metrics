import { ok, handler, requireRole } from '@/lib/api-helpers';
import { tick } from '@/lib/scheduler';

// 手动触发一次调度扫描（演示/排障用）
export async function POST() {
  return handler(async () => {
    requireRole('admin', 'developer');
    const ran = await tick();
    return ok({ ran });
  });
}
