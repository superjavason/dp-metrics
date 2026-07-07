import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { getDatasource, getAdapter } from '@/lib/adapters';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = (getDb().prepare('SELECT * FROM models WHERE deleted = 0').all() as any[]).map((r) => ({
      ...r,
      fields: JSON.parse(r.fields),
    }));
    return ok(rows);
  });
}

// 来源表注册（F1.1.1/F1.1.2：自动连接数据源检测字段，数值型自动标记可聚合）
export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { code, name, datasource_id, table_name, time_field, description } = await req.json();
    if (!code || !name || !datasource_id || !table_name) return fail('请完整填写来源表信息');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(code)) return fail('编码只能包含字母、数字、下划线');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table_name)) return fail('表名只能包含字母、数字、下划线');

    const ds = getDatasource(Number(datasource_id));
    const fields = await getAdapter(ds).introspect(table_name); // 字段自动检测
    if (time_field && !fields.some((f) => f.name === time_field)) return fail(`时间字段 ${time_field} 不在表结构中`);

    try {
      const r = getDb()
        .prepare('INSERT INTO models (code, datasource_id, name, table_name, time_field, description, fields, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
        .run(code, Number(datasource_id), name, table_name, time_field || '', description || '', JSON.stringify(fields));
      return ok({ id: r.lastInsertRowid, fields });
    } catch {
      return fail('来源表编码已存在');
    }
  });
}
