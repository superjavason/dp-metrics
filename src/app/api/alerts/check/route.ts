import { ok, handler, requireUser } from '@/lib/api-helpers';
import { runAlertCheck } from '@/lib/alerts';

// 手动执行一次预警检测
export async function POST() {
  return handler(async () => {
    requireUser();
    return ok(await runAlertCheck());
  });
}
