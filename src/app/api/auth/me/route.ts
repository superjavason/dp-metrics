import { ok, fail } from '@/lib/api-helpers';
import { currentUser } from '@/lib/auth';

export async function GET() {
  const user = currentUser();
  if (!user) return fail('未登录', 401);
  return ok(user);
}
