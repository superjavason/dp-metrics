import { NextRequest } from 'next/server';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';
import { getDatasource, getAdapter } from '@/lib/adapters';

// 连接测试
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireUser();
    const ds = getDatasource(Number(params.id));
    try {
      await getAdapter(ds).test();
      return ok({ connected: true });
    } catch (e) {
      return fail(`连接失败：${(e as Error).message}`);
    }
  });
}
