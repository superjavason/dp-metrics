'use client';

import { useRef, useState } from 'react';
import { Avatar, Button, Input, Space, Table, Tag, Typography, message } from 'antd';
import { RobotOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
import EChart from '@/components/EChart';
import { api } from '@/lib/client';

interface ChatMsg {
  role: 'user' | 'bot';
  text: string;
  result?: any;
  chartType?: 'line' | 'bar' | 'kpi' | null;
  metric?: any;
}

const SUGGESTIONS = [
  '近30天各大区的销售额',
  '今年毛利率趋势',
  '上月销量top5的产品',
  '近7天各渠道销售额',
  '今年GMV是多少',
  '去年能量饮料销量',
];

function chartOf(msg: ChatMsg) {
  const { result, chartType, metric } = msg;
  if (!result || !chartType || chartType === 'kpi' || result.rows.length === 0) return null;
  const dimKeys = result.columns.filter((c: any) => !c.isMetric && c.key !== '_time').map((c: any) => c.key);
  if (chartType === 'bar') {
    const dimKey = dimKeys[0];
    const rows = [...result.rows].sort((a: any, b: any) => (b[metric.code] || 0) - (a[metric.code] || 0));
    return {
      tooltip: {},
      grid: { left: 90, right: 30, top: 20, bottom: 40 },
      xAxis: { type: 'category', data: rows.map((r: any) => r[dimKey]), axisLabel: { rotate: rows.length > 8 ? 30 : 0 } },
      yAxis: { type: 'value' },
      series: [{ type: 'bar', data: rows.map((r: any) => r[metric.code]), itemStyle: { color: '#1677ff' } }],
    } as any;
  }
  // line
  const times = Array.from(new Set(result.rows.map((r: any) => r._time))).sort();
  const dimKey = dimKeys[0];
  let series: any[];
  if (dimKey) {
    const groups = Array.from(new Set(result.rows.map((r: any) => r[dimKey])));
    series = groups.map((g) => ({
      name: g,
      type: 'line',
      smooth: true,
      data: times.map((t) => result.rows.find((r: any) => r._time === t && r[dimKey] === g)?.[metric.code] ?? null),
    }));
  } else {
    series = [
      {
        type: 'line',
        smooth: true,
        areaStyle: { opacity: 0.08 },
        data: times.map((t) => result.rows.find((r: any) => r._time === t)?.[metric.code] ?? null),
      },
    ];
  }
  return {
    tooltip: { trigger: 'axis' },
    legend: dimKey ? { top: 0 } : undefined,
    grid: { left: 70, right: 30, top: dimKey ? 40 : 20, bottom: 40 },
    xAxis: { type: 'category', data: times },
    yAxis: { type: 'value' },
    series,
  } as any;
}

export default function ChatPage() {
  const [msgs, setMsgs] = useState<ChatMsg[]>([
    {
      role: 'bot',
      text: '您好，我是东鹏指标智能助手。您可以用自然语言问我指标数据，例如："近30天各大区的销售额"、"今年毛利率趋势"、"上月销量top5的产品"。',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const ask = async (q?: string) => {
    const question = (q ?? input).trim();
    if (!question || loading) return;
    setInput('');
    setMsgs((prev) => [...prev, { role: 'user', text: question }]);
    setLoading(true);
    try {
      const res = await api<any>('/api/chat', { method: 'POST', body: JSON.stringify({ question }) });
      setMsgs((prev) => [
        ...prev,
        { role: 'bot', text: res.answer, result: res.result, chartType: res.chartType, metric: res.metric },
      ]);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setLoading(false);
      setTimeout(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }), 100);
    }
  };

  return (
    <div className="page-card" style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 130px)' }}>
      <Typography.Title level={5}>智能问答（ChatBI）</Typography.Title>
      <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '8px 4px' }}>
        {msgs.map((m, i) => (
          <div key={i} style={{ display: 'flex', gap: 12, marginBottom: 20, flexDirection: m.role === 'user' ? 'row-reverse' : 'row' }}>
            <Avatar
              icon={m.role === 'user' ? <UserOutlined /> : <RobotOutlined />}
              style={{ background: m.role === 'user' ? '#87d068' : '#1677ff', flexShrink: 0 }}
            />
            <div style={{ maxWidth: '78%' }}>
              <div
                style={{
                  background: m.role === 'user' ? '#e6f4ff' : '#f5f5f5',
                  padding: '10px 14px',
                  borderRadius: 8,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {m.text}
              </div>
              {m.result && m.chartType && m.chartType !== 'kpi' && m.result.rows.length > 0 && (
                <div style={{ background: '#fff', border: '1px solid #f0f0f0', borderRadius: 8, marginTop: 8, padding: 12 }}>
                  <EChart option={chartOf(m)!} height={280} />
                  <Table
                    size="small"
                    rowKey={(_, idx) => String(idx)}
                    columns={m.result.columns.map((c: any) => ({
                      title: c.title,
                      dataIndex: c.key,
                      render: (v: any) => (typeof v === 'number' ? v.toLocaleString('zh-CN') : (v ?? '-')),
                    }))}
                    dataSource={m.result.rows.slice(0, 10)}
                    pagination={false}
                  />
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', gap: 12 }}>
            <Avatar icon={<RobotOutlined />} style={{ background: '#1677ff' }} />
            <div style={{ background: '#f5f5f5', padding: '10px 14px', borderRadius: 8 }}>正在分析…</div>
          </div>
        )}
      </div>
      <div>
        <Space wrap style={{ marginBottom: 8 }}>
          {SUGGESTIONS.map((s) => (
            <Tag key={s} style={{ cursor: 'pointer' }} color="blue" onClick={() => ask(s)}>
              {s}
            </Tag>
          ))}
        </Space>
        <Space.Compact style={{ width: '100%' }}>
          <Input
            size="large"
            placeholder="请输入您想查询的指标问题…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPressEnter={() => ask()}
          />
          <Button size="large" type="primary" icon={<SendOutlined />} onClick={() => ask()} loading={loading}>
            发送
          </Button>
        </Space.Compact>
      </div>
    </div>
  );
}
