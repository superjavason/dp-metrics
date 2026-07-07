// 企微智能表格推送（需求 2.6）
// 记录×字段 Mapping 模型：指标→记录ID，周期(MTD/QTD/YTD)→字段ID
// 可靠性：实例缺失先计算(R6.1.1)、覆盖更新幂等(R6.1.2)、失败重试3次间隔30秒、任务锁、数值校验、推送日志
import { getDb } from './db';
import { getMetricByCode } from './engine';
import { generateInstance, getInstance } from './instances';
import type { PushConfig } from './types';

const RETRY_LIMIT = 3;
const RETRY_INTERVAL_MS = Number(process.env.PUSH_RETRY_INTERVAL_MS || 30000);
const PUSH_TIMEOUT_MS = 10000;

const runningLocks = new Set<number>(); // 并发保护：同一配置同时只允许一次推送

export function rowToPushConfig(row: any): PushConfig {
  return {
    ...row,
    metric_codes: JSON.parse(row.metric_codes || '[]'),
    record_mapping: JSON.parse(row.record_mapping || '{}'),
    field_mapping: JSON.parse(row.field_mapping || '{}'),
  };
}

export function getPushConfig(id: number): PushConfig {
  const row = getDb().prepare('SELECT * FROM push_configs WHERE id = ? AND deleted = 0').get(id);
  if (!row) throw new Error(`推送配置不存在：${id}`);
  return rowToPushConfig(row);
}

// 构建推送数据（供预览与推送共用）
export async function buildPushPayload(config: PushConfig, baseMonth: string) {
  const records: { record_id: string; values: Record<string, number> }[] = [];
  const warnings: string[] = [];

  for (const code of config.metric_codes) {
    const metric = getMetricByCode(code);
    if (!metric) {
      warnings.push(`指标不存在，已跳过：${code}`);
      continue;
    }
    // R6.1.1：实例未生成则先触发计算
    let inst = getInstance(metric.id, baseMonth);
    if (!inst) inst = await generateInstance(metric.id, baseMonth);

    const recordId = config.record_mapping[code];
    if (!recordId) {
      warnings.push(`指标 ${code} 缺少记录映射，已跳过`);
      continue;
    }
    const values: Record<string, number> = {};
    for (const period of ['mtd', 'qtd', 'ytd'] as const) {
      const fieldId = config.field_mapping[period];
      if (!fieldId) continue;
      const v = inst[period];
      // 字段类型校验：仅推送数值（R6.1.4）
      if (v === null || typeof v !== 'number' || Number.isNaN(v)) {
        warnings.push(`指标 ${code} 的 ${period.toUpperCase()} 值非数值，已跳过该字段`);
        continue;
      }
      values[fieldId] = v;
    }
    records.push({ record_id: recordId, values });
  }

  return {
    payload: { base_month: baseMonth, update_mode: 'overwrite', records }, // 覆盖更新语义（R6.1.2 幂等）
    warnings,
  };
}

async function postWebhook(url: string, payload: object): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Webhook 返回 HTTP ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function executePush(configId: number, baseMonthOverride?: string, trigger: 'manual' | 'scheduled' = 'manual'): Promise<{ status: string; attempts: number; message: string; log_id: number }> {
  const config = getPushConfig(configId);
  if (!config.enabled) throw new Error('推送配置已禁用');
  if (runningLocks.has(configId)) throw new Error('该配置正在推送中，请稍后再试（并发保护）');
  runningLocks.add(configId);

  const db = getDb();
  const baseMonth = baseMonthOverride || config.base_month;
  try {
    const { payload, warnings } = await buildPushPayload(config, baseMonth);
    let attempts = 0;
    let lastError = '';
    let status = 'failed';

    while (attempts < RETRY_LIMIT) {
      attempts++;
      try {
        await postWebhook(config.webhook_url, payload);
        status = 'success';
        break;
      } catch (e) {
        lastError = (e as Error).message;
        if (attempts < RETRY_LIMIT) await sleep(RETRY_INTERVAL_MS);
      }
    }

    const message =
      status === 'success'
        ? `推送成功（${trigger === 'manual' ? '手动' : '定时'}，${payload.records.length} 条记录）${warnings.length ? '；警告：' + warnings.join('；') : ''}`
        : `推送失败（已重试 ${attempts} 次）：${lastError}${warnings.length ? '；警告：' + warnings.join('；') : ''}`;

    const logId = db
      .prepare('INSERT INTO push_logs (config_id, base_month, status, attempts, message, payload, pushed_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(configId, baseMonth, status, attempts, message, JSON.stringify(payload), new Date().toISOString()).lastInsertRowid as number;

    if (status !== 'success') {
      // 重试仍失败：记录失败告警（写入预警记录列表便于统一查看）
      db.prepare("INSERT INTO alert_records (rule_id, metric_id, value, message, level, triggered_at) VALUES (0, 0, 0, ?, 'critical', ?)").run(
        `【推送告警】配置「${config.name}」推送失败：${lastError}`,
        new Date().toISOString()
      );
    }
    return { status, attempts, message, log_id: logId };
  } finally {
    runningLocks.delete(configId);
  }
}
