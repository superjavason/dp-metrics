// 血缘分析：数据源 → 模型 → 原子指标 → 派生指标 → 复合指标
import { getDb } from './db';
import { extractIdentifiers } from './formula';
import { getMetricById, rowToMetric } from './engine';
import type { Metric } from './types';

export interface LineageNode {
  id: string; // 如 metric:1 / model:1 / ds:1
  name: string;
  category: 'datasource' | 'model' | 'atomic' | 'derived' | 'composite';
}

export interface LineageEdge {
  source: string;
  target: string;
}

export function buildLineage(metricId: number): { nodes: LineageNode[]; edges: LineageEdge[] } {
  const db = getDb();
  const nodes = new Map<string, LineageNode>();
  const edges: LineageEdge[] = [];
  const edgeSet = new Set<string>();

  function addNode(n: LineageNode) {
    if (!nodes.has(n.id)) nodes.set(n.id, n);
  }
  function addEdge(source: string, target: string) {
    const k = `${source}->${target}`;
    if (!edgeSet.has(k)) {
      edgeSet.add(k);
      edges.push({ source, target });
    }
  }

  function metricNodeId(m: Metric): string {
    return `metric:${m.id}`;
  }

  function addUpstream(m: Metric) {
    addNode({ id: metricNodeId(m), name: m.name, category: m.type });
    if (m.type === 'atomic' && m.model_id) {
      const model = db.prepare('SELECT * FROM models WHERE id = ?').get(m.model_id) as any;
      if (model) {
        addNode({ id: `model:${model.id}`, name: model.name, category: 'model' });
        addEdge(`model:${model.id}`, metricNodeId(m));
        const ds = db.prepare('SELECT * FROM datasources WHERE id = ?').get(model.datasource_id) as any;
        if (ds) {
          addNode({ id: `ds:${ds.id}`, name: ds.name, category: 'datasource' });
          addEdge(`ds:${ds.id}`, `model:${model.id}`);
        }
      }
    } else if (m.type === 'derived' && m.parent_metric_id) {
      const parent = getMetricById(m.parent_metric_id);
      if (parent) {
        addEdge(`metric:${parent.id}`, metricNodeId(m));
        addUpstream(parent);
      }
    } else if (m.type === 'composite' && m.formula) {
      for (const code of extractIdentifiers(m.formula)) {
        const row = db.prepare('SELECT * FROM metrics WHERE code = ?').get(code) as any;
        if (row) {
          const member = rowToMetric(row);
          addEdge(`metric:${member.id}`, metricNodeId(m));
          addUpstream(member);
        }
      }
    }
  }

  function addDownstream(m: Metric) {
    addNode({ id: metricNodeId(m), name: m.name, category: m.type });
    // 派生指标下游
    const children = (db.prepare('SELECT * FROM metrics WHERE parent_metric_id = ?').all(m.id) as any[]).map(rowToMetric);
    for (const c of children) {
      addEdge(metricNodeId(m), `metric:${c.id}`);
      addDownstream(c);
    }
    // 复合指标下游
    const composites = (db.prepare("SELECT * FROM metrics WHERE type = 'composite'").all() as any[]).map(rowToMetric);
    for (const c of composites) {
      if (c.formula && extractIdentifiers(c.formula).includes(m.code)) {
        addEdge(metricNodeId(m), `metric:${c.id}`);
        addNode({ id: `metric:${c.id}`, name: c.name, category: 'composite' });
      }
    }
  }

  const metric = getMetricById(metricId);
  if (!metric) throw new Error('指标不存在');
  addUpstream(metric);
  addDownstream(metric);
  return { nodes: Array.from(nodes.values()), edges };
}
