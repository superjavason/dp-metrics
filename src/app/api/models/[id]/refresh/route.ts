import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';
import { getDatasource, getAdapter } from '@/lib/adapters';

// 字段手动刷新（F1.1.7 / R1.1.3）：重新检测表结构
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const model = getDb().prepare('SELECT * FROM models WHERE id = ? AND deleted = 0').get(Number(params.id)) as any;
    if (!model) return fail('来源表不存在', 404);
    const ds = getDatasource(model.datasource_id);
    const fresh = await getAdapter(ds).introspect(model.table_name);
    // 保留已有的中文名与语义标注
    const old = JSON.parse(model.fields) as any[];
    const merged = fresh.map((f) => {
      const prev = old.find((o) => o.name === f.name);
      return { ...f, label: prev?.label || f.name, ftype: prev?.ftype };
    });
    getDb().prepare('UPDATE models SET fields = ? WHERE id = ?').run(JSON.stringify(merged), model.id);
    return ok(merged);
  });
}
