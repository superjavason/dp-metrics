import { NextRequest } from 'next/server';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';
import { getMetricById, previewMetricSql } from '@/lib/engine';

// 计算逻辑预览（F2.1.2）：返回自动生成的查询逻辑与示例结果（限100行，F2.1.6）
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    const result = await previewMetricSql(metric.code);
    return ok({ ...result, manual_adjusted: metric.manual_adjusted, custom_sql: metric.custom_sql });
  });
}
