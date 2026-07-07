import { NextRequest } from 'next/server';
import { ok, handler, requireRole } from '@/lib/api-helpers';
import { refreshDataset } from '@/lib/datasets';

// 手动更新数据集（F5.1.9，全量覆盖）
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    return ok(await refreshDataset(Number(params.id)));
  });
}
