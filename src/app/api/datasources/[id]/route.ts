import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';
import { encrypt } from '@/lib/crypto';
import { invalidatePool } from '@/lib/adapters';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const ds = getDb().prepare('SELECT * FROM datasources WHERE id = ? AND deleted = 0').get(id) as any;
    if (!ds) return fail('数据源不存在', 404);
    if (ds.type === 'builtin') return fail('内置数据源不可编辑');
    const body = await req.json();
    getDb()
      .prepare('UPDATE datasources SET name = ?, host = ?, port = ?, username = ?, database = ?, description = ?, enabled = ?, password_enc = ? WHERE id = ?')
      .run(
        body.name ?? ds.name,
        body.host ?? ds.host,
        body.port ?? ds.port,
        body.username ?? ds.username,
        body.database ?? ds.database,
        body.description ?? ds.description,
        body.enabled === undefined ? ds.enabled : body.enabled ? 1 : 0,
        body.password ? encrypt(body.password) : ds.password_enc,
        id
      );
    invalidatePool(id);
    return ok();
  });
}

// 软删除（被来源表引用时禁止）
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const ds = getDb().prepare('SELECT * FROM datasources WHERE id = ? AND deleted = 0').get(id) as any;
    if (!ds) return fail('数据源不存在', 404);
    if (ds.type === 'builtin') return fail('内置数据源不可删除');
    const used = getDb().prepare('SELECT name FROM models WHERE datasource_id = ? AND deleted = 0').get(id) as any;
    if (used) return fail(`数据源被来源表「${used.name}」引用，请先解除引用`);
    getDb().prepare('UPDATE datasources SET deleted = 1 WHERE id = ?').run(id);
    invalidatePool(id);
    return ok();
  });
}
