import { NextRequest } from 'next/server';
import { ok, handler, requireRole } from '@/lib/api-helpers';
import { publishDataset } from '@/lib/datasets';

// 发布数据集（F5.1.6/F5.1.7）：生成结果表 + 自动创建调度任务
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    return ok(await publishDataset(Number(params.id)));
  });
}
