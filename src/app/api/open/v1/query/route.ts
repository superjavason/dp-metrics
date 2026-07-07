import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler } from '@/lib/api-helpers';
import { queryMetrics, getMetricByCode } from '@/lib/engine';
import type { QueryRequest } from '@/lib/types';

// 开放 API：外部系统通过 API Key 查询已发布的公开指标
// 请求头：X-API-Key: <key>
export async function POST(req: NextRequest) {
  return handler(async () => {
    const apiKey = req.headers.get('x-api-key');
    if (!apiKey) return fail('缺少 X-API-Key 请求头', 401);
    const keyRow = getDb().prepare('SELECT * FROM api_keys WHERE key = ? AND enabled = 1').get(apiKey);
    if (!keyRow) return fail('API Key 无效或已禁用', 401);

    const body = (await req.json()) as QueryRequest;
    if (!body.codes || body.codes.length === 0) return fail('请指定指标编码 codes');
    for (const code of body.codes) {
      const m = getMetricByCode(code);
      if (!m) return fail(`指标不存在：${code}`);
      if (m.status !== 'published') return fail(`指标未发布：${code}`);
      if (m.visibility !== 'public') return fail(`指标为受限指标，开放 API 不可访问：${code}`, 403);
    }
    const result = await queryMetrics(body);
    delete result.sql;
    return ok(result);
  });
}
