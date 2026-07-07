import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const model = getDb().prepare('SELECT * FROM models WHERE id = ? AND deleted = 0').get(id) as any;
    if (!model) return fail('来源表不存在', 404);
    const body = await req.json();
    getDb()
      .prepare('UPDATE models SET name = ?, description = ?, time_field = ?, enabled = ? WHERE id = ?')
      .run(body.name ?? model.name, body.description ?? model.description, body.time_field ?? model.time_field, body.enabled === undefined ? model.enabled : body.enabled ? 1 : 0, id);
    return ok();
  });
}

// 软删除（R1.1.2：被指标引用时禁止）
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const usedMetric = getDb().prepare('SELECT code FROM metrics WHERE model_id = ?').get(id) as any;
    if (usedMetric) return fail(`来源表被指标 ${usedMetric.code} 引用，请先解除引用关系`);
    const usedDim = getDb().prepare('SELECT code FROM dimensions WHERE dim_model_id = ? AND deleted = 0').get(id) as any;
    if (usedDim) return fail(`来源表被维度 ${usedDim.code} 引用，请先解除引用关系`);
    getDb().prepare('UPDATE models SET deleted = 1 WHERE id = ?').run(id);
    return ok();
  });
}
