import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    const dims = getDb().prepare('SELECT * FROM dimensions WHERE deleted = 0 ORDER BY id').all() as any[];
    const models = getDb().prepare('SELECT id, name FROM models WHERE deleted = 0').all() as any[];
    return ok(dims.map((d) => ({ ...d, dim_model_name: models.find((m) => m.id === d.dim_model_id)?.name || null })));
  });
}

// 维度定义（F3.1.3 / 2.3.4：支持直接引用事实表字段，或通过维度表关联引用）
export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { code, name, field, dim_model_id, fact_key, dim_key, description } = await req.json();
    if (!code || !name || !field) return fail('编码、名称、字段均不能为空');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(code)) return fail('编码只能包含字母、数字、下划线');
    if (dim_model_id) {
      const model = getDb().prepare('SELECT fields FROM models WHERE id = ? AND deleted = 0').get(dim_model_id) as any;
      if (!model) return fail('维度表不存在');
      const fields = (JSON.parse(model.fields) as { name: string }[]).map((f) => f.name);
      if (!fields.includes(field)) return fail('字段必须来自所选维度表');
      if (!fact_key || !dim_key) return fail('表关联引用需要填写事实表外键与维度表主键');
      if (!fields.includes(dim_key)) return fail('维度表主键必须来自维度表字段');
    }
    try {
      const r = getDb()
        .prepare('INSERT INTO dimensions (code, name, field, dim_model_id, fact_key, dim_key, description, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
        .run(code, name, field, dim_model_id ?? null, fact_key ?? null, dim_key ?? null, description || '');
      return ok({ id: r.lastInsertRowid });
    } catch {
      return fail('维度编码已存在');
    }
  });
}
