import { NextRequest } from 'next/server';
import { ok, handler, requireRole } from '@/lib/api-helpers';
import { getDataset, runDatasetQuery } from '@/lib/datasets';

// 数据集预览（F5.1.5）：返回查询逻辑与前100行计算结果
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const ds = getDataset(Number(params.id));
    const result = await runDatasetQuery(ds, 100);
    return ok(result);
  });
}
