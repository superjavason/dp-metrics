import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    return ok(getDb().prepare('SELECT * FROM dimensions ORDER BY id').all());
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { code, name, field, description } = await req.json();
    if (!code || !name || !field) return fail('编码、名称、绑定字段均不能为空');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(code)) return fail('编码只能包含字母、数字、下划线');
    const model = getDb().prepare('SELECT fields FROM models WHERE id = 1').get() as any;
    const fields = JSON.parse(model.fields) as { name: string; ftype: string }[];
    if (!fields.some((f) => f.name === field && f.ftype === 'dimension')) return fail('绑定字段必须是模型中的维度字段');
    try {
      const r = getDb().prepare('INSERT INTO dimensions (code, name, field, description) VALUES (?, ?, ?, ?)').run(code, name, field, description || '');
      return ok({ id: r.lastInsertRowid });
    } catch {
      return fail('维度编码已存在');
    }
  });
}
