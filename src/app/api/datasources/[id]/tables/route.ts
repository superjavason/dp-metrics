import { NextRequest } from 'next/server';
import { ok, handler, requireUser } from '@/lib/api-helpers';
import { getDatasource, getAdapter } from '@/lib/adapters';

// 列出数据源中的表（来源表注册时从数据源中选取）
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireUser();
    const ds = getDatasource(Number(params.id));
    const tables = await getAdapter(ds).listTables();
    return ok(tables);
  });
}
