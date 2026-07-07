import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';
import { getAdapterById } from '@/lib/adapters';

// 维度可选值（供筛选下拉框使用）
export async function GET(_req: NextRequest, { params }: { params: { code: string } }) {
  return handler(async () => {
    requireUser();
    const dim = getDb().prepare('SELECT * FROM dimensions WHERE code = ? AND deleted = 0').get(params.code) as any;
    if (!dim) return fail('维度不存在');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(dim.field)) return fail('维度字段非法');

    // 独立维度表 → 查维度表；否则 → 查含该字段的第一个事实表
    let model: any;
    if (dim.dim_model_id) {
      model = getDb().prepare('SELECT * FROM models WHERE id = ? AND deleted = 0').get(dim.dim_model_id);
    } else {
      const models = getDb().prepare('SELECT * FROM models WHERE deleted = 0').all() as any[];
      model = models.find((m) => (JSON.parse(m.fields) as any[]).some((f) => f.name === dim.field));
    }
    if (!model) return fail('找不到维度对应的数据表');
    const adapter = getAdapterById(model.datasource_id);
    const rows = await adapter.query(`SELECT DISTINCT ${dim.field} AS v FROM ${model.table_name} ORDER BY v LIMIT 200`);
    return ok(rows.map((r: any) => String(r.v)));
  });
}
