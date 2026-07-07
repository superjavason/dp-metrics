import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';

// 维度可选值（供筛选下拉框使用）
export async function GET(_req: NextRequest, { params }: { params: { code: string } }) {
  return handler(() => {
    requireUser();
    const dim = getDb().prepare('SELECT * FROM dimensions WHERE code = ?').get(params.code) as any;
    if (!dim) return fail('维度不存在');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(dim.field)) return fail('维度字段非法');
    const rows = getDb().prepare(`SELECT DISTINCT ${dim.field} AS v FROM dw_sales_order ORDER BY v LIMIT 200`).all() as any[];
    return ok(rows.map((r) => String(r.v)));
  });
}
