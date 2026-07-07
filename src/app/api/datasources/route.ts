import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { encrypt } from '@/lib/crypto';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb().prepare('SELECT id, code, name, type, host, port, username, database, description, enabled FROM datasources WHERE deleted = 0').all() as any[];
    const models = getDb().prepare('SELECT datasource_id, COUNT(*) AS c FROM models WHERE deleted = 0 GROUP BY datasource_id').all() as any[];
    return ok(rows.map((r) => ({ ...r, model_count: models.find((m) => m.datasource_id === r.id)?.c || 0 })));
  });
}

// 注册数据源（需求 2.1.4：数据库类型固定 postgres，密码加密存储）
export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { code, name, host, port, username, password, database, description } = await req.json();
    if (!code || !name || !host || !port || !username || !database) return fail('请完整填写数据源连接信息');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(code)) return fail('编码只能包含字母、数字、下划线');
    try {
      const r = getDb()
        .prepare(
          "INSERT INTO datasources (code, name, type, host, port, username, password_enc, database, description, enabled) VALUES (?, ?, 'postgres', ?, ?, ?, ?, ?, ?, 1)"
        )
        .run(code, name, host, Number(port), username, password ? encrypt(password) : null, database, description || '');
      return ok({ id: r.lastInsertRowid });
    } catch {
      return fail('数据源编码已存在');
    }
  });
}
