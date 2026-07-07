import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const id = Number(params.id);
    const used = (getDb().prepare('SELECT code, qualifier_ids FROM metrics').all() as any[]).find((m) =>
      (JSON.parse(m.qualifier_ids || '[]') as number[]).includes(id)
    );
    if (used) return fail(`该限定被指标 ${used.code} 引用，无法删除`);
    getDb().prepare('DELETE FROM qualifiers WHERE id = ?').run(id);
    return ok();
  });
}
