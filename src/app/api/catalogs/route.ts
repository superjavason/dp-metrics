import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb().prepare('SELECT * FROM catalogs ORDER BY sort, id').all();
    return ok(rows);
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { name, parent_id } = await req.json();
    if (!name) return fail('目录名称不能为空');
    const r = getDb().prepare('INSERT INTO catalogs (name, parent_id, sort) VALUES (?, ?, 99)').run(name, parent_id ?? null);
    return ok({ id: r.lastInsertRowid });
  });
}
