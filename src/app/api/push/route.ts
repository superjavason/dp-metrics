import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { rowToPushConfig } from '@/lib/push';
import { getMetricByCode } from '@/lib/engine';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = (getDb().prepare('SELECT * FROM push_configs WHERE deleted = 0 ORDER BY id DESC').all() as any[]).map(rowToPushConfig);
    const tasks = getDb().prepare("SELECT * FROM schedule_tasks WHERE type = 'push' AND deleted = 0").all() as any[];
    return ok(rows.map((c) => ({ ...c, task: tasks.find((t) => t.target_id === c.id) || null })));
  });
}

function validate(body: any): string | null {
  if (!body.code || !body.name || !body.webhook_url || !body.base_month) return '编码、名称、Webhook地址、基准月份不能为空';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(body.code)) return '编码只能包含字母、数字、下划线';
  if (!/^\d{4}-\d{2}$/.test(body.base_month)) return '基准月份格式应为 YYYY-MM';
  if (!Array.isArray(body.metric_codes) || body.metric_codes.length === 0) return '请至少选择一个指标';
  for (const code of body.metric_codes) {
    if (!getMetricByCode(code)) return `指标不存在：${code}`;
  }
  return null;
}

// 推送配置创建（F6.1.1），trigger_type=scheduled 时自动创建定时推送任务（F6.1.5）
export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const body = await req.json();
    const err = validate(body);
    if (err) return fail(err);
    try {
      const r = getDb()
        .prepare(
          `INSERT INTO push_configs (code, name, description, metric_codes, base_month, webhook_url, record_mapping, field_mapping, trigger_type, enabled)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          body.code,
          body.name,
          body.description || '',
          JSON.stringify(body.metric_codes),
          body.base_month,
          body.webhook_url,
          JSON.stringify(body.record_mapping || {}),
          JSON.stringify(body.field_mapping || { mtd: 'fld_mtd', qtd: 'fld_qtd', ytd: 'fld_ytd' }),
          body.trigger_type || 'manual'
        );
      const configId = r.lastInsertRowid as number;
      if (body.trigger_type === 'scheduled') {
        getDb()
          .prepare("INSERT INTO schedule_tasks (name, type, target_id, cycle, time, day, enabled, paused) VALUES (?, 'push', ?, ?, ?, ?, 1, 0)")
          .run(`${body.name}定时推送`, configId, body.schedule_cycle || 'month', body.schedule_time || '09:00', body.schedule_day ?? 1);
      }
      return ok({ id: configId });
    } catch {
      return fail('推送配置编码已存在');
    }
  });
}
