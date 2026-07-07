import { NextRequest } from 'next/server';
import { ok, handler, requireUser } from '@/lib/api-helpers';
import { getDatasetResult } from '@/lib/datasets';

// 查看数据集结果表数据
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireUser();
    return ok(getDatasetResult(Number(params.id)));
  });
}
