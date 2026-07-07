import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { rowToMetric, getMetricById } from '@/lib/engine';
import { canViewMetric } from '@/lib/auth';

// 指标详情（附目录/模型/原子指标/限定的名称）
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    const user = requireUser();
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    const db = getDb();
    const catalog = metric.catalog_id ? (db.prepare('SELECT name FROM catalogs WHERE id = ?').get(metric.catalog_id) as any) : null;
    const model = metric.model_id ? (db.prepare('SELECT name, table_name FROM models WHERE id = ?').get(metric.model_id) as any) : null;
    const parent = metric.parent_metric_id ? getMetricById(metric.parent_metric_id) : null;
    const qualifiers =
      metric.qualifier_ids.length > 0
        ? db.prepare(`SELECT * FROM qualifiers WHERE id IN (${metric.qualifier_ids.map(() => '?').join(',')})`).all(...metric.qualifier_ids)
        : [];
    const fav = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND metric_id = ?').get(user.id, metric.id);
    const accessible = canViewMetric(user, metric);
    const pendingAccess = db
      .prepare("SELECT 1 FROM approvals WHERE type = 'access' AND metric_id = ? AND applicant_id = ? AND status = 'pending'")
      .get(metric.id, user.id);
    return ok({
      ...metric,
      catalog_name: catalog?.name || null,
      model_name: model?.name || null,
      table_name: model?.table_name || null,
      parent_name: parent?.name || null,
      parent_code: parent?.code || null,
      qualifiers,
      favorite: !!fav,
      accessible,
      access_pending: !!pendingAccess,
    });
  });
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    const body = await req.json();
    const now = new Date().toISOString();
    getDb()
      .prepare(
        `UPDATE metrics SET name = ?, alias = ?, catalog_id = ?, time_period = ?, qualifier_ids = ?, formula = ?, unit = ?, decimals = ?, description = ?, visibility = ?, dimension_codes = ?, agg = ?, measure_expr = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        body.name ?? metric.name,
        body.alias ?? metric.alias,
        body.catalog_id ?? metric.catalog_id,
        body.time_period ?? metric.time_period,
        JSON.stringify(body.qualifier_ids ?? metric.qualifier_ids),
        body.formula ?? metric.formula,
        body.unit ?? metric.unit,
        body.decimals ?? metric.decimals,
        body.description ?? metric.description,
        body.visibility ?? metric.visibility,
        JSON.stringify(body.dimension_codes ?? metric.dimension_codes),
        body.agg ?? metric.agg,
        body.measure_expr ?? metric.measure_expr,
        now,
        metric.id
      );
    return ok();
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    if (metric.status === 'published') return fail('已发布指标请先下线再删除');
    const db = getDb();
    const child = db.prepare('SELECT code FROM metrics WHERE parent_metric_id = ?').get(metric.id) as any;
    if (child) return fail(`存在派生指标 ${child.code} 引用该指标，无法删除`);
    const composites = db.prepare("SELECT code, formula FROM metrics WHERE type = 'composite'").all() as any[];
    for (const c of composites) {
      if (c.formula && new RegExp(`\\b${metric.code}\\b`).test(c.formula)) {
        return fail(`复合指标 ${c.code} 的公式引用该指标，无法删除`);
      }
    }
    db.prepare('DELETE FROM metrics WHERE id = ?').run(metric.id);
    return ok();
  });
}
