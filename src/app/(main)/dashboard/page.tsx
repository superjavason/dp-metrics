'use client';

import { useEffect, useState } from 'react';
import { Col, Row, Spin, Typography, message } from 'antd';
import EChart from '@/components/EChart';
import { api, fmtNum, rateText } from '@/lib/client';

// 东鹏经营驾驶舱：核心 KPI + 趋势 + 区域/渠道/产品分布
const KPIS = [
  { code: 'xse_ytd', name: '年累计销售额', unit: '元', decimals: 0 },
  { code: 'xse_mtd', name: '当月销售额', unit: '元', decimals: 0 },
  { code: 'xse_7d', name: '近7天销售额', unit: '元', decimals: 0 },
  { code: 'mll', name: '毛利率', unit: '%', decimals: 2 },
  { code: 'jxs', name: '活跃经销商数', unit: '家', decimals: 0 },
  { code: 'wds', name: '动销终端数', unit: '个', decimals: 0 },
];

function dateStr(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export default function DashboardPage() {
  const [snapshots, setSnapshots] = useState<Record<string, any>>({});
  const [trend, setTrend] = useState<any>(null);
  const [byRegion, setByRegion] = useState<any>(null);
  const [byChannel, setByChannel] = useState<any>(null);
  const [byProduct, setByProduct] = useState<any>(null);

  useEffect(() => {
    api('/api/metrics/snapshots', { method: 'POST', body: JSON.stringify({ codes: KPIS.map((k) => k.code) }) })
      .then(setSnapshots)
      .catch((e) => message.error(e.message));

    const year = new Date().getFullYear();
    const q = (body: any) => api('/api/query', { method: 'POST', body: JSON.stringify(body) });
    q({ codes: ['xse', 'xl'], grain: 'month', startDate: `${year - 1}-01-01`, endDate: dateStr(-1) })
      .then(setTrend)
      .catch(() => {});
    q({ codes: ['xse'], dimensions: ['region'], grain: 'total', startDate: dateStr(-30), endDate: dateStr(-1) })
      .then(setByRegion)
      .catch(() => {});
    q({ codes: ['xse'], dimensions: ['channel'], grain: 'total', startDate: dateStr(-30), endDate: dateStr(-1) })
      .then(setByChannel)
      .catch(() => {});
    q({ codes: ['xl'], dimensions: ['product'], grain: 'total', startDate: dateStr(-30), endDate: dateStr(-1) })
      .then(setByProduct)
      .catch(() => {});
  }, []);

  return (
    <div>
      <Typography.Title level={4} style={{ marginBottom: 16 }}>
        东鹏经营驾驶舱
      </Typography.Title>
      <Row gutter={[16, 16]}>
        {KPIS.map((k) => {
          const snap = snapshots[k.code];
          const yoy = rateText(snap?.yoy);
          return (
            <Col span={4} key={k.code}>
              <div className="kpi-card">
                <Typography.Text type="secondary">{k.name}</Typography.Text>
                <div style={{ fontSize: 22, fontWeight: 600, margin: '6px 0' }}>
                  {snap ? fmtNum(snap.value, k.unit, k.decimals) : <Spin size="small" />}
                </div>
                <span style={{ fontSize: 12, color: yoy.color }}>同比 {yoy.text}</span>
              </div>
            </Col>
          );
        })}
      </Row>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col span={24}>
          <div className="page-card">
            <Typography.Title level={5}>销售额 / 销量月度趋势（近两年）</Typography.Title>
            {trend ? (
              <EChart
                height={320}
                option={{
                  tooltip: { trigger: 'axis' },
                  legend: { top: 0 },
                  grid: { left: 70, right: 70, top: 40, bottom: 30 },
                  xAxis: { type: 'category', data: trend.rows.map((r: any) => r._time) },
                  yAxis: [
                    { type: 'value', name: '销售额(元)' },
                    { type: 'value', name: '销量(箱)' },
                  ],
                  series: [
                    {
                      name: '销售额',
                      type: 'bar',
                      data: trend.rows.map((r: any) => r.xse),
                      itemStyle: { color: '#1677ff' },
                    },
                    {
                      name: '销量',
                      type: 'line',
                      yAxisIndex: 1,
                      smooth: true,
                      data: trend.rows.map((r: any) => r.xl),
                      itemStyle: { color: '#fa8c16' },
                    },
                  ],
                }}
              />
            ) : (
              <Spin style={{ display: 'block', margin: '60px auto' }} />
            )}
          </div>
        </Col>
      </Row>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col span={8}>
          <div className="page-card">
            <Typography.Title level={5}>近30天各大区销售额</Typography.Title>
            {byRegion ? (
              <EChart
                height={300}
                option={{
                  tooltip: {},
                  grid: { left: 80, right: 20, top: 20, bottom: 30 },
                  xAxis: { type: 'value' },
                  yAxis: {
                    type: 'category',
                    data: [...byRegion.rows].sort((a: any, b: any) => a.xse - b.xse).map((r: any) => r.region),
                  },
                  series: [
                    {
                      type: 'bar',
                      data: [...byRegion.rows].sort((a: any, b: any) => a.xse - b.xse).map((r: any) => r.xse),
                      itemStyle: { color: '#1677ff' },
                    },
                  ],
                }}
              />
            ) : (
              <Spin style={{ display: 'block', margin: '60px auto' }} />
            )}
          </div>
        </Col>
        <Col span={8}>
          <div className="page-card">
            <Typography.Title level={5}>近30天渠道销售额构成</Typography.Title>
            {byChannel ? (
              <EChart
                height={300}
                option={{
                  tooltip: { formatter: '{b}: {d}%' },
                  series: [
                    {
                      type: 'pie',
                      radius: ['40%', '68%'],
                      data: byChannel.rows.map((r: any) => ({ name: r.channel, value: r.xse })),
                      label: { formatter: '{b}\n{d}%' },
                    },
                  ],
                }}
              />
            ) : (
              <Spin style={{ display: 'block', margin: '60px auto' }} />
            )}
          </div>
        </Col>
        <Col span={8}>
          <div className="page-card">
            <Typography.Title level={5}>近30天各产品销量</Typography.Title>
            {byProduct ? (
              <EChart
                height={300}
                option={{
                  tooltip: {},
                  grid: { left: 110, right: 20, top: 20, bottom: 30 },
                  xAxis: { type: 'value' },
                  yAxis: {
                    type: 'category',
                    data: [...byProduct.rows].sort((a: any, b: any) => a.xl - b.xl).map((r: any) => r.product),
                  },
                  series: [
                    {
                      type: 'bar',
                      data: [...byProduct.rows].sort((a: any, b: any) => a.xl - b.xl).map((r: any) => r.xl),
                      itemStyle: { color: '#52c41a' },
                    },
                  ],
                }}
              />
            ) : (
              <Spin style={{ display: 'block', margin: '60px auto' }} />
            )}
          </div>
        </Col>
      </Row>
    </div>
  );
}
