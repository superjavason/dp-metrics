import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { resolveWindow } from '@/lib/windows';
import { defaultEndDate } from '@/lib/engine';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb().prepare('SELECT * FROM time_windows ORDER BY builtin DESC, id').all() as any[];
    const end = defaultEndDate();
    return ok(
      rows.map((w) => {
        let preview: string | null = null;
        try {
          const win = resolveWindow(w, end);
          preview = win ? `${win.start} ~ ${win.end}` : '跟随查询范围';
        } catch {
          preview = null;
        }
        return { ...w, preview };
      })
    );
  });
}

// 自定义时间窗口（2.4.3）
export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { code, name, wtype, n, custom_rule, description } = await req.json();
    if (!code || !name || !wtype) return fail('编码、名称、窗口类型不能为空');
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(code)) return fail('编码只能包含字母、数字、下划线');
    if (!['MTD', 'QTD', 'YTD', 'LAST_N_DAYS', 'ROLLING_N_MONTHS', 'CUSTOM'].includes(wtype)) return fail('不支持的窗口类型');
    if ((wtype === 'ROLLING_N_MONTHS' || wtype === 'LAST_N_DAYS') && (!n || n < 1)) return fail('请填写滚动月数/天数');
    if (wtype === 'CUSTOM') {
      try {
        resolveWindow({ wtype: 'CUSTOM', n: null, custom_rule } as any, defaultEndDate());
      } catch (e) {
        return fail((e as Error).message);
      }
    }
    try {
      const r = getDb()
        .prepare('INSERT INTO time_windows (code, name, wtype, n, custom_rule, description, builtin, enabled) VALUES (?, ?, ?, ?, ?, ?, 0, 1)')
        .run(code, name, wtype, n ?? null, custom_rule ?? null, description || '');
      return ok({ id: r.lastInsertRowid });
    } catch {
      return fail('窗口编码已存在');
    }
  });
}
