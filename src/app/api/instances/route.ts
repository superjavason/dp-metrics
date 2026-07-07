import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { generateInstances, listInstances } from '@/lib/instances';

// 实例列表
export async function GET(req: NextRequest) {
  return handler(() => {
    requireUser();
    const sp = req.nextUrl.searchParams;
    return ok(
      listInstances({
        metric_id: sp.get('metric_id') ? Number(sp.get('metric_id')) : undefined,
        base_month: sp.get('base_month') || undefined,
      })
    );
  });
}

// 实例生成（F2.2.1 单指标 / F2.2.2 批量 / F2.2.3 按数据集）
export async function POST(req: NextRequest) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { metric_ids, dataset_id, base_month } = await req.json();
    if (!base_month) return fail('请选择基准月份');

    let ids: number[] = Array.isArray(metric_ids) ? metric_ids.map(Number) : [];
    if (dataset_id) {
      const ds = getDb().prepare('SELECT metrics FROM datasets WHERE id = ? AND deleted = 0').get(Number(dataset_id)) as any;
      if (!ds) return fail('数据集不存在');
      const codes = (JSON.parse(ds.metrics) as { code: string }[]).map((m) => m.code);
      const rows = getDb().prepare(`SELECT id FROM metrics WHERE code IN (${codes.map(() => '?').join(',')})`).all(...codes) as any[];
      ids = rows.map((r) => r.id);
    }
    if (ids.length === 0) return fail('请选择要生成实例的指标');
    const result = await generateInstances(ids, base_month);
    return ok(result);
  });
}
