import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser, requireRole } from '@/lib/api-helpers';
import { rowToMetric, getMetricByCode, getMetricById, validateMeasureExpr } from '@/lib/engine';
import { extractIdentifiers, validateFormula } from '@/lib/formula';
import { canViewMetric } from '@/lib/auth';
import { validateFilterTree } from '@/lib/validate';

export async function GET(req: NextRequest) {
  return handler(() => {
    const user = requireUser();
    const sp = req.nextUrl.searchParams;
    const conds: string[] = [];
    const params: any[] = [];
    if (sp.get('market') === '1') conds.push("status = 'published'");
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
    const favs = new Set((getDb().prepare('SELECT metric_id FROM favorites WHERE user_id = ?').all(user.id) as any[]).map((r) => r.metric_id));
    const windows = getDb().prepare('SELECT id, name FROM time_windows').all() as any[];
    return ok(
      rows.map((m) => ({
        ...m,
        favorite: favs.has(m.id),
        accessible: canViewMetric(user, m),
        window_name: windows.find((w) => w.id === m.time_window_id)?.name || null,
      }))
    );
  });
}

// 衍生指标公式环检测（嵌套递归展开的前提）
function checkFormulaCycle(selfCode: string, formula: string, visited: Set<string> = new Set()): void {
  for (const code of extractIdentifiers(formula)) {
    if (code === selfCode || visited.has(code)) throw new Error(`公式存在循环引用：${code}`);
    const member = getMetricByCode(code);
    if (!member) throw new Error(`公式引用的指标不存在：${code}`);
    if (member.type === 'composite' && member.formula) {
      visited.add(code);
      checkFormulaCycle(selfCode, member.formula, visited);
      visited.delete(code);
    }
  }
}

function validateMetricPayload(body: any, selfCode?: string): string | null {
  if (!body.code || !body.name || !body.type) return '编码、名称、类型不能为空';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(body.code)) return '编码只能包含字母、数字、下划线';
  try {
    if (body.type === 'atomic') {
      if (!body.model_id || !body.agg || !body.measure_expr) return '原子指标必须选择来源表、聚合方式和取值字段';
      if (!['flow', 'stock'].includes(body.semantic_type)) return '原子指标必须选择语义类型（流量型/存量型）';
      const model = getDb().prepare('SELECT fields FROM models WHERE id = ? AND deleted = 0').get(body.model_id) as any;
      if (!model) return '来源表不存在';
      const fields = (JSON.parse(model.fields) as { name: string }[]).map((f) => f.name).concat(['id']);
      if (body.agg === 'EXPR') {
        validateMeasureExpr(body.measure_expr, fields);
      } else if (!fields.includes(body.measure_expr)) {
        return '取值字段必须来自来源表字段';
      }
    } else if (body.type === 'derived') {
      if (!body.parent_metric_id) return '派生指标必须选择基础指标';
      const parent = getMetricById(Number(body.parent_metric_id));
      if (!parent) return '基础指标不存在';
      if (parent.type === 'composite') return '派生指标只能基于原子指标或派生指标创建（支持链式）';
      if (selfCode && parent.code === selfCode) return '派生指标不能引用自身';
      if (!body.time_window_id) return '派生指标必须选择时间窗口';
      if (body.filter_tree) validateFilterTree(body.filter_tree);
    } else if (body.type === 'composite') {
      if (!body.formula) return '衍生指标必须填写计算公式';
      validateFormula(body.formula);
      checkFormulaCycle(selfCode || body.code, body.formula);
    } else {
      return '未知指标类型';
    }
  } catch (e) {
    return (e as Error).message;
  }
  return null;
}

// 衍生指标语义类型推断：引用含 Stock 则为 Stock（可手动覆盖）
function inferCompositeSemantic(formula: string): 'flow' | 'stock' {
  for (const code of extractIdentifiers(formula)) {
    const m = getMetricByCode(code);
    if (m?.semantic_type === 'stock') return 'stock';
  }
  return 'flow';
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireRole('admin', 'developer');
    const body = await req.json();
    const err = validateMetricPayload(body);
    if (err) return fail(err);
    if (getMetricByCode(body.code)) return fail('指标编码已存在');

    // 语义类型：派生继承 / 衍生推断（可覆盖）
    let semantic = body.semantic_type || 'flow';
    if (body.type === 'derived') {
      const parent = getMetricById(Number(body.parent_metric_id))!;
      semantic = parent.semantic_type; // 自动继承，不可手动修改
    } else if (body.type === 'composite') {
      semantic = body.semantic_type || inferCompositeSemantic(body.formula);
    }

    const now = new Date().toISOString();
    const r = getDb()
      .prepare(
        `INSERT INTO metrics (code, name, alias, type, semantic_type, catalog_id, model_id, agg, measure_expr, parent_metric_id, time_window_id, filter_tree, formula, unit, decimals, description, owner, visibility, status, dimension_codes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
      )
      .run(
        body.code,
        body.name,
        body.alias || '',
        body.type,
        semantic,
        body.catalog_id ?? null,
        body.type === 'atomic' ? body.model_id : null,
        body.type === 'atomic' ? body.agg : null,
        body.type === 'atomic' ? body.measure_expr : null,
        body.type === 'derived' ? body.parent_metric_id : null,
        body.time_window_id ?? null,
        body.type === 'derived' && body.filter_tree ? JSON.stringify(body.filter_tree) : null,
        body.type === 'composite' ? body.formula : null,
        body.unit || '',
        body.decimals ?? 2,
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
