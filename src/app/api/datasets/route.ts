import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { rowToDataset } from '@/lib/datasets';
import { getMetricByCode } from '@/lib/engine';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = (getDb().prepare('SELECT * FROM datasets WHERE deleted = 0 ORDER BY id DESC').all() as any[]).map(rowToDataset);
    const tasks = getDb().prepare("SELECT * FROM schedule_tasks WHERE type = 'dataset' AND deleted = 0").all() as any[];
    return ok(rows.map((d) => ({ ...d, task: tasks.find((t) => t.target_id === d.id) || null })));
  });
}

function validatePayload(body: any): string | null {
  if (!body.code || !body.name || !body.theme) return '编码、名称、所属主题不能为空';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(body.code)) return '编码只能包含字母、数字、下划线';
  if (!Array.isArray(body.metrics) || body.metrics.length === 0) return '请至少选择一个指标';
  for (const m of body.metrics) {
    if (!getMetricByCode(m.code)) return `指标不存在：${m.code}`;
  }
  if (!['day', 'week', 'month'].includes(body.schedule_cycle || 'day')) return '调度周期只能为 日/周/月';
  if (!/^\d{2}:\d{2}$/.test(body.schedule_time || '08:00')) return '调度时间格式应为 HH:mm';
  return null;
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireRole('admin', 'developer');
    const body = await req.json();
    const err = validatePayload(body);
    if (err) return fail(err);
    try {
      const r = getDb()
        .prepare(
          `INSERT INTO datasets (code, name, theme, description, metrics, dimensions, grain, filters, range_days, schedule_cycle, schedule_time, schedule_day, owner)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          body.code,
          body.name,
          body.theme,
          body.description || '',
          JSON.stringify(body.metrics),
          JSON.stringify(body.dimensions || []),
          body.grain || 'month',
          JSON.stringify(body.filters || []),
          body.range_days || 365,
          body.schedule_cycle || 'day',
          body.schedule_time || '08:00',
          body.schedule_day ?? null,
          user.name
        );
      return ok({ id: r.lastInsertRowid });
    } catch {
      return fail('数据集编码已存在');
    }
  });
}
