// 智能问答（ChatBI）规则式自然语言解析器
// 解析：指标（名称/别名匹配）、维度（各/按/分…）、时间短语、TopN、趋势
// 预留 LLM 接入点：可将 parseQuestion 替换为大模型结构化输出

import { getDb } from './db';
import { defaultEndDate, rowToMetric } from './engine';
import type { Metric, QueryRequest } from './types';

export interface ParsedQuestion {
  ok: boolean;
  message?: string;
  metric?: Metric;
  query?: QueryRequest;
  chartType?: 'line' | 'bar' | 'kpi';
  explain?: string;
}

function fmt(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return fmt(d);
}

// 维度关键词 → 维度编码
const DIM_KEYWORDS: [string, string][] = [
  ['大区', 'region'],
  ['区域', 'region'],
  ['省份', 'province'],
  ['省', 'province'],
  ['渠道', 'channel'],
  ['产品', 'product'],
  ['品类', 'category'],
  ['经销商', 'dealer_id'],
];

function parseTime(q: string): { start: string; end: string; label: string } {
  const end = defaultEndDate();
  const year = Number(end.slice(0, 4));

  let m = q.match(/[近最][近]?\s*(\d+)\s*[天日]/);
  if (m) {
    const n = Number(m[1]);
    return { start: addDays(end, -(n - 1)), end, label: `近${n}天` };
  }
  m = q.match(/[近最][近]?\s*(\d+)\s*个?月/);
  if (m) {
    const n = Number(m[1]);
    return { start: addDays(end, -(n * 30 - 1)), end, label: `近${n}个月` };
  }
  m = q.match(/(20\d{2})\s*年/);
  if (m) {
    const y = Number(m[1]);
    const e = y === year ? end : `${y}-12-31`;
    return { start: `${y}-01-01`, end: e, label: `${y}年` };
  }
  if (/今年|本年|年度至今|YTD/i.test(q)) return { start: `${year}-01-01`, end, label: '今年' };
  if (/去年|上年/.test(q)) return { start: `${year - 1}-01-01`, end: `${year - 1}-12-31`, label: '去年' };
  if (/本月|当月/.test(q)) return { start: end.slice(0, 8) + '01', end, label: '本月' };
  if (/上月|上个月/.test(q)) {
    const d = new Date(end + 'T00:00:00');
    d.setDate(1);
    d.setDate(0); // 上月最后一天
    const lastEnd = fmt(d);
    return { start: lastEnd.slice(0, 8) + '01', end: lastEnd, label: '上月' };
  }
  if (/本周|这周/.test(q)) {
    const d = new Date(end + 'T00:00:00');
    const dow = d.getDay() === 0 ? 7 : d.getDay();
    return { start: addDays(end, -(dow - 1)), end, label: '本周' };
  }
  // 默认近30天
  return { start: addDays(end, -29), end, label: '近30天' };
}

function matchMetric(q: string): Metric | null {
  const rows = getDb().prepare("SELECT * FROM metrics WHERE status = 'published'").all() as any[];
  const metrics = rows.map(rowToMetric);
  let best: Metric | null = null;
  let bestLen = 0;
  for (const m of metrics) {
    const names = [m.name, ...m.alias.split(',').map((s) => s.trim())].filter(Boolean);
    for (const n of names) {
      if (n && q.includes(n) && n.length > bestLen) {
        best = m;
        bestLen = n.length;
      }
    }
  }
  return best;
}

export function parseQuestion(q: string): ParsedQuestion {
  const question = q.trim();
  if (!question) return { ok: false, message: '请输入问题' };

  const metric = matchMetric(question);
  if (!metric) {
    const samples = (getDb().prepare("SELECT name FROM metrics WHERE status = 'published' LIMIT 8").all() as any[])
      .map((r) => r.name)
      .join('、');
    return {
      ok: false,
      message: `抱歉，我没有识别出您想查询的指标。您可以试试这些已发布指标：${samples}。例如问："近30天各大区的销售额"。`,
    };
  }

  // 维度
  const dims: string[] = [];
  for (const [kw, code] of DIM_KEYWORDS) {
    if (new RegExp(`[各按分每]\\s*个?\\s*${kw}`).test(question) || new RegExp(`${kw}\\s*(分布|排名|排行|对比|构成|占比)`).test(question)) {
      if (!dims.includes(code)) dims.push(code);
    }
  }

  // TopN
  let limit: number | undefined;
  const topM = question.match(/top\s*(\d+)|前\s*(\d+)\s*[名个位]/i);
  if (topM) {
    limit = Number(topM[1] || topM[2]);
    // TopN 一般隐含一个维度：没有显式维度时按问题中的实体词猜测
    if (dims.length === 0) {
      for (const [kw, code] of DIM_KEYWORDS) {
        if (question.includes(kw)) {
          dims.push(code);
          break;
        }
      }
    }
  }

  const time = parseTime(question);
  const isTrend = /趋势|走势|变化|曲线/.test(question);

  let query: QueryRequest;
  let chartType: 'line' | 'bar' | 'kpi';
  let explain: string;

  if (isTrend) {
    const spanDays = Math.round((new Date(time.end).getTime() - new Date(time.start).getTime()) / 86400000);
    const grain = spanDays > 92 ? 'month' : 'day';
    query = { codes: [metric.code], dimensions: dims.slice(0, 1), startDate: time.start, endDate: time.end, grain };
    chartType = 'line';
    explain = `${time.label}「${metric.name}」按${grain === 'month' ? '月' : '日'}趋势${dims.length ? '，按维度分组' : ''}`;
  } else if (dims.length > 0) {
    query = { codes: [metric.code], dimensions: dims, startDate: time.start, endDate: time.end, grain: 'total', limit };
    chartType = 'bar';
    explain = `${time.label}「${metric.name}」按维度汇总${limit ? `（Top ${limit}）` : ''}`;
  } else {
    query = { codes: [metric.code], startDate: time.start, endDate: time.end, grain: 'total', compare: 'yoy' };
    chartType = 'kpi';
    explain = `${time.label}「${metric.name}」汇总值（含同比）`;
  }

  return { ok: true, metric, query, chartType, explain };
}
