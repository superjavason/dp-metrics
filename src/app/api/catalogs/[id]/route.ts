import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { name } = await req.json();
    if (!name) return fail('目录名称不能为空');
    getDb().prepare('UPDATE catalogs SET name = ? WHERE id = ?').run(name, Number(params.id));
    return ok();
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const db = getDb();
    const child = db.prepare('SELECT 1 FROM catalogs WHERE parent_id = ?').get(id);
    if (child) return fail('该目录下存在子目录，无法删除');
    const used = db.prepare('SELECT 1 FROM metrics WHERE catalog_id = ?').get(id);
    if (used) return fail('该目录下存在指标，无法删除');
    db.prepare('DELETE FROM catalogs WHERE id = ?').run(id);
    return ok();
  });
}
