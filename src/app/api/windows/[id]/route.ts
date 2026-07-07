import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireRole } from '@/lib/api-helpers';

// 业务规则 R4.1.1/R4.1.2：内置窗口不可删改；自定义窗口被引用时提示
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const w = getDb().prepare('SELECT * FROM time_windows WHERE id = ?').get(Number(params.id)) as any;
    if (!w) return fail('时间窗口不存在', 404);
    if (w.builtin) return fail('系统内置时间窗口不可修改');
    const body = await req.json();
    getDb()
      .prepare('UPDATE time_windows SET name = ?, n = ?, custom_rule = ?, description = ?, enabled = ? WHERE id = ?')
      .run(body.name ?? w.name, body.n ?? w.n, body.custom_rule ?? w.custom_rule, body.description ?? w.description, body.enabled === undefined ? w.enabled : body.enabled ? 1 : 0, w.id);
    return ok();
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const w = getDb().prepare('SELECT * FROM time_windows WHERE id = ?').get(Number(params.id)) as any;
    if (!w) return fail('时间窗口不存在', 404);
    if (w.builtin) return fail('系统内置时间窗口不可删除');
    const used = getDb().prepare('SELECT code FROM metrics WHERE time_window_id = ?').get(w.id) as any;
    if (used) return fail(`时间窗口被指标 ${used.code} 引用，请先解除引用`);
    getDb().prepare('DELETE FROM time_windows WHERE id = ?').run(w.id);
    return ok();
  });
}
