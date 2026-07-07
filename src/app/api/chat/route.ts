import { NextRequest } from 'next/server';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';
import { parseQuestion } from '@/lib/chatbi';
import { queryMetrics } from '@/lib/engine';
import { canViewMetric } from '@/lib/auth';

function formatValue(v: number | null, unit: string, decimals: number): string {
  if (v === null) return '-';
  let num: string;
  if (Math.abs(v) >= 100000000) num = (v / 100000000).toFixed(2) + ' 亿';
  else if (Math.abs(v) >= 10000) num = (v / 10000).toFixed(2) + ' 万';
  else num = v.toFixed(decimals);
  return `${num}${unit}`;
}

// 智能问答：解析问题 → 查询 → 生成回答
export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireUser();
    const { question } = await req.json();
    if (!question) return fail('请输入问题');

    const parsed = parseQuestion(question);
    if (!parsed.ok || !parsed.query || !parsed.metric) {
      return ok({ answer: parsed.message, result: null, chartType: null, metric: null });
    }
    if (!canViewMetric(user, parsed.metric)) {
      return ok({
        answer: `指标「${parsed.metric.name}」为受限指标，您暂无查看权限，可在指标详情页申请权限。`,
        result: null,
        chartType: null,
        metric: null,
      });
    }

    const result = await queryMetrics(parsed.query);
    delete result.sql;
    const m = parsed.metric;
    let answer: string;

    if (parsed.chartType === 'kpi') {
      const row = result.rows[0];
      const val = (row?.[m.code] as number) ?? null;
      const rate = row?.[`${m.code}__rate`] as number | undefined;
      answer = `${parsed.explain}：${formatValue(val, m.unit, m.decimals)}`;
      if (rate !== undefined && rate !== null) {
        answer += `，同比${rate >= 0 ? '增长' : '下降'} ${Math.abs(rate)}%`;
      }
      answer += '。';
    } else if (parsed.chartType === 'bar') {
      const dimKey = parsed.query.dimensions![0];
      const sorted = [...result.rows].sort((a, b) => (Number(b[m.code]) || 0) - (Number(a[m.code]) || 0));
      const top = sorted[0];
      const dimTitle = result.columns.find((c) => c.key === dimKey)?.title || dimKey;
      answer = `${parsed.explain}，共 ${result.rows.length} 组。其中「${top?.[dimKey]}」最高，${m.name}为 ${formatValue(
        (top?.[m.code] as number) ?? null,
        m.unit,
        m.decimals
      )}（按${dimTitle}统计）。`;
    } else {
      const vals = result.rows.map((r) => Number(r[m.code]) || 0);
      const maxIdx = vals.indexOf(Math.max(...vals));
      answer = `${parsed.explain}，共 ${result.rows.length} 个数据点，峰值出现在 ${result.rows[maxIdx]?._time}（${formatValue(
        vals[maxIdx],
        m.unit,
        m.decimals
      )}）。`;
    }

    return ok({
      answer,
      result,
      chartType: parsed.chartType,
      metric: { code: m.code, name: m.name, unit: m.unit, decimals: m.decimals },
      explain: parsed.explain,
    });
  });
}
