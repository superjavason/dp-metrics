// 监控预警：对已发布指标执行阈值/同比波动检测
import { getDb } from './db';
import { metricSnapshot, getMetricById } from './engine';
import type { AlertRule } from './types';

const CONDITION_LABELS: Record<string, string> = {
  gt: '高于阈值',
  lt: '低于阈值',
  yoy_up: '同比上升超过',
  yoy_down: '同比下降超过',
};

export function conditionLabel(c: string): string {
  return CONDITION_LABELS[c] || c;
}

// 运行所有启用规则，返回本次新产生的预警数
export async function runAlertCheck(): Promise<{ checked: number; triggered: number }> {
  const db = getDb();
  const rules = db.prepare('SELECT * FROM alert_rules WHERE enabled = 1').all() as AlertRule[];
  let triggered = 0;
  const now = new Date().toISOString();
  const ins = db.prepare(
    'INSERT INTO alert_records (rule_id, metric_id, value, message, level, triggered_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  for (const rule of rules) {
    const metric = getMetricById(rule.metric_id);
    if (!metric || metric.status !== 'published') continue;
    let snap;
    try {
      snap = await metricSnapshot(metric.code);
    } catch {
      continue;
    }
    if (snap.value === null) continue;

    let hit = false;
    let message = '';
    const unit = metric.unit || '';
    if (rule.condition === 'gt' && snap.value > rule.threshold) {
      hit = true;
      message = `「${metric.name}」当前值 ${snap.value}${unit}，高于阈值 ${rule.threshold}${unit}`;
    } else if (rule.condition === 'lt' && snap.value < rule.threshold) {
      hit = true;
      message = `「${metric.name}」当前值 ${snap.value}${unit}，低于阈值 ${rule.threshold}${unit}`;
    } else if (rule.condition === 'yoy_up' && snap.yoy !== null && snap.yoy > rule.threshold) {
      hit = true;
      message = `「${metric.name}」同比上升 ${snap.yoy}%，超过 ${rule.threshold}% 预警线`;
    } else if (rule.condition === 'yoy_down' && snap.yoy !== null && snap.yoy < -rule.threshold) {
      hit = true;
      message = `「${metric.name}」同比下降 ${Math.abs(snap.yoy)}%，超过 ${rule.threshold}% 预警线`;
    }

    if (hit) {
      const level = rule.condition === 'yoy_down' || rule.condition === 'lt' ? 'critical' : 'warning';
      ins.run(rule.id, metric.id, snap.value, message, level, now);
      triggered++;
    }
  }
  return { checked: rules.length, triggered };
}
