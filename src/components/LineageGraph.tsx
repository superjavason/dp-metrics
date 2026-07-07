'use client';

import { useEffect, useState } from 'react';
import { Empty, Spin } from 'antd';
import EChart from './EChart';
import { api } from '@/lib/client';

const CATEGORY_META: Record<string, { name: string; color: string }> = {
  datasource: { name: '数据源', color: '#8c8c8c' },
  model: { name: '数据模型', color: '#13c2c2' },
  atomic: { name: '原子指标', color: '#1677ff' },
  derived: { name: '派生指标', color: '#52c41a' },
  composite: { name: '复合指标', color: '#722ed1' },
};

export default function LineageGraph({ metricId }: { metricId: number }) {
  const [data, setData] = useState<{ nodes: any[]; edges: any[] } | null>(null);

  useEffect(() => {
    api(`/api/metrics/${metricId}/lineage`).then(setData).catch(() => setData({ nodes: [], edges: [] }));
  }, [metricId]);

  if (!data) return <Spin style={{ display: 'block', margin: '40px auto' }} />;
  if (data.nodes.length === 0) return <Empty description="暂无血缘数据" />;

  const categories = Object.values(CATEGORY_META).map((c) => ({ name: c.name }));
  const catIndex = (c: string) => Object.keys(CATEGORY_META).indexOf(c);

  // 简单分层布局：datasource → model → atomic → derived → composite
  const layerX: Record<string, number> = { datasource: 60, model: 240, atomic: 440, derived: 640, composite: 840 };
  const layerCount: Record<string, number> = {};
  const nodes = data.nodes.map((n) => {
    layerCount[n.category] = (layerCount[n.category] || 0) + 1;
    return {
      id: n.id,
      name: n.name,
      category: catIndex(n.category),
      x: layerX[n.category] || 500,
      y: 60 + (layerCount[n.category] - 1) * 90,
      symbolSize: 14,
      itemStyle: { color: CATEGORY_META[n.category]?.color },
      label: { show: true, fontSize: 12 },
    };
  });

  return (
    <EChart
      height={Math.max(300, Math.max(...Object.values(layerCount), 1) * 90 + 80)}
      option={{
        tooltip: {},
        legend: { data: categories.map((c) => c.name), bottom: 0 },
        series: [
          {
            type: 'graph',
            layout: 'none',
            categories,
            data: nodes,
            links: data.edges.map((e) => ({ source: e.source, target: e.target })),
            roam: true,
            edgeSymbol: ['none', 'arrow'],
            edgeSymbolSize: 8,
            lineStyle: { color: '#bbb', width: 1.5, curveness: 0.1 },
            label: { position: 'bottom' },
          },
        ],
      }}
    />
  );
}
