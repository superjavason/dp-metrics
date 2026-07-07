import { NextRequest } from 'next/server';
import { randomBytes } from 'crypto';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole, requireUser } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    return ok(getDb().prepare('SELECT * FROM api_keys ORDER BY id DESC').all());
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { name } = await req.json();
    if (!name) return fail('应用名称不能为空');
    const key = 'dpk_' + randomBytes(16).toString('hex');
    const r = getDb().prepare('INSERT INTO api_keys (name, key, enabled, created_at) VALUES (?, ?, 1, ?)').run(name, key, new Date().toISOString());
    return ok({ id: r.lastInsertRowid, key });
  });
}
