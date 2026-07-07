import { NextRequest } from 'next/server';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';
import { metricSnapshot, getMetricByCode } from '@/lib/engine';
import { canViewMetric } from '@/lib/auth';

// 批量获取指标快照（当前值/同比/环比），供市场卡片与看板使用
export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireUser();
    const { codes } = await req.json();
    if (!Array.isArray(codes) || codes.length === 0) return fail('codes 不能为空');
    if (codes.length > 50) return fail('单次最多查询 50 个指标');
    const data: Record<string, any> = {};
    for (const code of codes) {
      const metric = getMetricByCode(code);
      if (!metric || metric.status !== 'published') continue;
      if (!canViewMetric(user, metric)) {
        data[code] = { restricted: true };
        continue;
      }
      try {
        data[code] = await metricSnapshot(code);
      } catch (e) {
        data[code] = { error: (e as Error).message };
      }
    }
    return ok(data);
  });
}
