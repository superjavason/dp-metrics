import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { rowToMetric, getMetricByCode, getMetricById, validateMeasureExpr } from '@/lib/engine';
import { extractIdentifiers, validateFormula } from '@/lib/formula';
import { canViewMetric } from '@/lib/auth';

// 指标列表。查询参数：status / type / catalog_id / keyword / mine=1(我负责的) / market=1(市场视角，仅已发布)
export async function GET(req: NextRequest) {
  return handler(() => {
    const user = requireUser();
    const sp = req.nextUrl.searchParams;
    const conds: string[] = [];
    const params: any[] = [];
    if (sp.get('market') === '1') {
      conds.push("status = 'published'");
    }
    if (sp.get('status')) {
      conds.push('status = ?');
      params.push(sp.get('status'));
    }
    if (sp.get('type')) {
      conds.push('type = ?');
      params.push(sp.get('type'));
    }
    if (sp.get('catalog_id')) {
      conds.push('catalog_id = ?');
      params.push(Number(sp.get('catalog_id')));
    }
    if (sp.get('keyword')) {
      conds.push('(name LIKE ? OR code LIKE ? OR alias LIKE ? OR description LIKE ?)');
      const kw = `%${sp.get('keyword')}%`;
      params.push(kw, kw, kw, kw);
    }
    const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
    const rows = (getDb().prepare(`SELECT * FROM metrics${where} ORDER BY id`).all(...params) as any[]).map(rowToMetric);
    const favs = new Set(
      (getDb().prepare('SELECT metric_id FROM favorites WHERE user_id = ?').all(user.id) as any[]).map((r) => r.metric_id)
    );
    const data = rows.map((m) => ({
      ...m,
      favorite: favs.has(m.id),
      accessible: canViewMetric(user, m),
    }));
    return ok(data);
  });
}

function validateMetricPayload(body: any): string | null {
  if (!body.code || !body.name || !body.type) return '编码、名称、类型不能为空';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(body.code)) return '编码只能包含字母、数字、下划线';
  if (body.type === 'atomic') {
    if (!body.model_id || !body.agg || !body.measure_expr) return '原子指标必须选择模型、聚合方式和度量字段';
    const model = getDb().prepare('SELECT fields FROM models WHERE id = ?').get(body.model_id) as any;
    if (!model) return '模型不存在';
    const fields = (JSON.parse(model.fields) as { name: string }[]).map((f) => f.name).concat(['id']);
    if (body.agg === 'EXPR') {
      try {
        validateMeasureExpr(body.measure_expr, fields);
      } catch (e) {
        return (e as Error).message;
      }
    } else if (!fields.includes(body.measure_expr)) {
      return '度量字段必须来自模型字段';
    }
  } else if (body.type === 'derived') {
    if (!body.parent_metric_id) return '派生指标必须选择原子指标';
    const parent = getMetricById(Number(body.parent_metric_id));
    if (!parent || parent.type !== 'atomic') return '派生指标只能基于原子指标创建';
  } else if (body.type === 'composite') {
    if (!body.formula) return '复合指标必须填写计算公式';
    try {
      validateFormula(body.formula);
    } catch (e) {
      return (e as Error).message;
    }
    for (const code of extractIdentifiers(body.formula)) {
      const member = getMetricByCode(code);
      if (!member) return `公式引用的指标不存在：${code}`;
      if (member.type === 'composite') return `复合指标不允许嵌套复合指标：${code}`;
    }
  } else {
    return '未知指标类型';
  }
  return null;
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireRole('admin', 'developer');
    const body = await req.json();
    const err = validateMetricPayload(body);
    if (err) return fail(err);
    if (getMetricByCode(body.code)) return fail('指标编码已存在');
    const now = new Date().toISOString();
    const r = getDb()
      .prepare(
        `INSERT INTO metrics (code, name, alias, type, catalog_id, model_id, agg, measure_expr, parent_metric_id, time_period, qualifier_ids, formula, unit, decimals, description, owner, visibility, status, dimension_codes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
      )
      .run(
        body.code,
        body.name,
        body.alias || '',
        body.type,
        body.catalog_id ?? null,
        body.type === 'atomic' ? body.model_id : null,
        body.type === 'atomic' ? body.agg : null,
        body.type === 'atomic' ? body.measure_expr : null,
        body.type === 'derived' ? body.parent_metric_id : null,
        body.time_period || 'natural',
        JSON.stringify(body.qualifier_ids || []),
        body.type === 'composite' ? body.formula : null,
        body.unit || '',
        body.decimals ?? 0,
        body.description || '',
        user.name,
        body.visibility || 'public',
        JSON.stringify(body.dimension_codes || []),
        now,
        now
      );
    return ok({ id: r.lastInsertRowid });
  });
}
