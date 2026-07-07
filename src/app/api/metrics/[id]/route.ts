import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { rowToMetric, getMetricById, getWindowById } from '@/lib/engine';
import { canViewMetric } from '@/lib/auth';
import { extractIdentifiers, validateFormula } from '@/lib/formula';
import { validateFilterTree } from '@/lib/validate';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    const user = requireUser();
    const metric = getMetricById(Number(params.id));
    if (!metric) return fail('指标不存在', 404);
    const db = getDb();
    const catalog = metric.catalog_id ? (db.prepare('SELECT name FROM catalogs WHERE id = ?').get(metric.catalog_id) as any) : null;
    const model = metric.model_id ? (db.prepare('SELECT name, table_name FROM models WHERE id = ?').get(metric.model_id) as any) : null;
    const parent = metric.parent_metric_id ? getMetricById(metric.parent_metric_id) : null;
    const win = getWindowById(metric.time_window_id);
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
      parent_type: parent?.type || null,
      window_name: win.name,
      window_code: win.code,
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

    try {
      if (body.filter_tree) validateFilterTree(body.filter_tree);
      if (body.formula !== undefined && body.formula !== null && metric.type === 'composite') {
        validateFormula(body.formula);
        for (const code of extractIdentifiers(body.formula)) {
          if (code === metric.code) return fail('公式不能引用自身');
        }
      }
    } catch (e) {
      return fail((e as Error).message);
    }

    // 手动调整查询逻辑（F2.1.3）：设置 custom_sql 后标记 manual_adjusted，自动生成不再覆盖
    let customSql = metric.custom_sql;
    let manualAdjusted = metric.manual_adjusted;
    if (body.custom_sql !== undefined) {
      if (body.custom_sql) {
        const s = String(body.custom_sql).trim().toUpperCase();
        if (!s.startsWith('SELECT') && !s.startsWith('WITH')) return fail('手动调整的查询逻辑仅允许 SELECT 语句');
        customSql = body.custom_sql;
        manualAdjusted = 1;
      } else {
        customSql = null;
        manualAdjusted = 0;
      }
    }

    const now = new Date().toISOString();
    getDb()
      .prepare(
        `UPDATE metrics SET name = ?, alias = ?, catalog_id = ?, time_window_id = ?, filter_tree = ?, formula = ?, unit = ?, decimals = ?, description = ?, visibility = ?, dimension_codes = ?, agg = ?, measure_expr = ?, semantic_type = ?, custom_sql = ?, manual_adjusted = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        body.name ?? metric.name,
        body.alias ?? metric.alias,
        body.catalog_id ?? metric.catalog_id,
        body.time_window_id !== undefined ? body.time_window_id : metric.time_window_id,
        body.filter_tree !== undefined ? (body.filter_tree ? JSON.stringify(body.filter_tree) : null) : metric.filter_tree ? JSON.stringify(metric.filter_tree) : null,
        body.formula ?? metric.formula,
        body.unit ?? metric.unit,
        body.decimals ?? metric.decimals,
        body.description ?? metric.description,
        body.visibility ?? metric.visibility,
        JSON.stringify(body.dimension_codes ?? metric.dimension_codes),
        body.agg ?? metric.agg,
        body.measure_expr ?? metric.measure_expr,
        metric.type === 'derived' ? metric.semantic_type : (body.semantic_type ?? metric.semantic_type),
        customSql,
        manualAdjusted,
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
        return fail(`衍生指标 ${c.code} 的公式引用该指标，无法删除`);
      }
    }
    db.prepare('DELETE FROM metrics WHERE id = ?').run(metric.id);
    return ok();
  });
}
