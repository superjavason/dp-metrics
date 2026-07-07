import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

function findDim(code: string): any {
  return getDb().prepare('SELECT * FROM dimensions WHERE code = ? AND deleted = 0').get(code);
}

// 维度被指标引用检查（R3.1.1）：可用维度列表或过滤条件树引用
function dimensionUsedBy(dim: any): string | null {
  const metrics = getDb().prepare('SELECT code, dimension_codes, filter_tree FROM metrics').all() as any[];
  for (const m of metrics) {
    if ((JSON.parse(m.dimension_codes || '[]') as string[]).includes(dim.code)) return m.code;
    if (m.filter_tree && m.filter_tree.includes(`"dimension_id":${dim.id}`)) return m.code;
  }
  const datasets = getDb().prepare('SELECT code, dimensions FROM datasets WHERE deleted = 0').all() as any[];
  for (const d of datasets) {
    if ((JSON.parse(d.dimensions || '[]') as { code: string }[]).some((x) => x.code === dim.code)) return `数据集:${d.code}`;
  }
  return null;
}

export async function PUT(req: NextRequest, { params }: { params: { code: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const dim = findDim(params.code);
    if (!dim) return fail('维度不存在', 404);
    const body = await req.json();
    getDb()
      .prepare('UPDATE dimensions SET name = ?, description = ?, enabled = ? WHERE id = ?')
      .run(body.name ?? dim.name, body.description ?? dim.description, body.enabled === undefined ? dim.enabled : body.enabled ? 1 : 0, dim.id);
    return ok();
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { code: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const dim = findDim(params.code);
    if (!dim) return fail('维度不存在', 404);
    const usedBy = dimensionUsedBy(dim);
    if (usedBy) return fail(`维度被 ${usedBy} 引用，请先解除引用关系`);
    getDb().prepare('UPDATE dimensions SET deleted = 1 WHERE id = ?').run(dim.id);
    return ok();
  });
}
