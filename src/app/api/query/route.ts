import { NextRequest } from 'next/server';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';
import { queryMetrics, getMetricByCode } from '@/lib/engine';
import { canViewMetric } from '@/lib/auth';
import { extractIdentifiers } from '@/lib/formula';
import type { QueryRequest } from '@/lib/types';

// 指标查询（自助分析/详情页/看板统一入口）
export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireUser();
    const body = (await req.json()) as QueryRequest;
    if (!body.codes || body.codes.length === 0) return fail('请选择指标');
    if (body.codes.length > 10) return fail('单次最多查询 10 个指标');

    // 权限校验（复合指标同时校验成员）
    const toCheck = new Set<string>(body.codes);
    for (const code of body.codes) {
      const m = getMetricByCode(code);
      if (m?.type === 'composite' && m.formula) {
        extractIdentifiers(m.formula).forEach((c) => toCheck.add(c));
      }
    }
    for (const code of Array.from(toCheck)) {
      const m = getMetricByCode(code);
      if (!m) return fail(`指标不存在：${code}`);
      if (!canViewMetric(user, m)) return fail(`您没有指标「${m.name}」的查看权限，请先在指标详情页申请`, 403);
    }

    const result = await queryMetrics(body);
    // 非管理角色不返回 SQL
    if (user.role === 'analyst') delete result.sql;
    return ok(result);
  });
}
