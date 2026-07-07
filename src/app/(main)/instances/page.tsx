'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DatePicker, Select, Space, Table, Tag, Typography, message } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { api, fmtNum } from '@/lib/client';
import { TYPE_LABELS } from '@/lib/types';

const TYPE_COLORS: Record<string, string> = { atomic: 'blue', derived: 'green', composite: 'purple' };

export default function InstancesPage() {
  const [metrics, setMetrics] = useState<any[]>([]);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [instances, setInstances] = useState<any[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [datasetId, setDatasetId] = useState<number | undefined>();
  const [baseMonth, setBaseMonth] = useState<Dayjs>(dayjs().subtract(1, 'month'));
  const [filterMonth, setFilterMonth] = useState<Dayjs | null>(null);
  const [generating, setGenerating] = useState(false);
  const [me, setMe] = useState<any>(null);

  const load = useCallback(() => {
    const sp = filterMonth ? `?base_month=${filterMonth.format('YYYY-MM')}` : '';
    api<any[]>(`/api/instances${sp}`).then(setInstances);
  }, [filterMonth]);

  useEffect(() => {
    api<any[]>('/api/metrics').then(setMetrics);
    api<any[]>('/api/datasets').then(setDatasets).catch(() => {});
    api('/api/auth/me').then(setMe);
  }, []);

  useEffect(load, [load]);

  const generate = async () => {
    if (selected.length === 0 && !datasetId) {
      message.warning('请选择指标或数据集');
      return;
    }
    setGenerating(true);
    try {
      const r = await api<{ success: any[]; errors: any[] }>('/api/instances', {
        method: 'POST',
        body: JSON.stringify({
          metric_ids: selected.length ? selected : undefined,
          dataset_id: datasetId,
          base_month: baseMonth.format('YYYY-MM'),
        }),
      });
      message.success(`实例生成完成：成功 ${r.success.length} 个${r.errors.length ? `，失败 ${r.errors.length} 个（${r.errors[0].message}）` : ''}`);
      load();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const isDev = me?.role === 'admin' || me?.role === 'developer';

  return (
    <div>
      {isDev && (
        <div className="page-card" style={{ marginBottom: 16 }}>
          <Typography.Title level={5}>指标实例生成</Typography.Title>
          <Typography.Paragraph type="secondary">
            选择指标与基准月份，系统按语义类型自动计算 月累计(MTD) / 季累计(QTD) / 年累计(YTD) 三个周期的实例值并落库（同月覆盖）。
            衍生指标在查询层完成计算（子查询拼装，除零返回0）。
          </Typography.Paragraph>
          <Space wrap>
            <Select
              mode="multiple"
              placeholder="选择指标（可多选，批量生成）"
              style={{ minWidth: 380 }}
              optionFilterProp="label"
              value={selected}
              onChange={setSelected}
              maxTagCount={4}
              options={metrics.map((m) => ({ label: `${m.name}（${m.code}）`, value: m.id }))}
            />
            <span>或按数据集：</span>
            <Select
              allowClear
              placeholder="选择主题数据集"
              style={{ width: 220 }}
              value={datasetId}
              onChange={setDatasetId}
              options={datasets.map((d) => ({ label: d.name, value: d.id }))}
            />
            <DatePicker picker="month" value={baseMonth} onChange={(v) => v && setBaseMonth(v)} allowClear={false} />
            <Button type="primary" icon={<ThunderboltOutlined />} loading={generating} onClick={generate}>
              生成实例
            </Button>
          </Space>
        </div>
      )}

      <div className="page-card">
        <Space style={{ marginBottom: 12 }}>
          <Typography.Title level={5} style={{ margin: 0 }}>
            实例数据
          </Typography.Title>
          <DatePicker picker="month" placeholder="按基准月份筛选" value={filterMonth} onChange={setFilterMonth} />
        </Space>
        <Table
          rowKey="id"
          size="middle"
          dataSource={instances}
          pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条实例` }}
          columns={[
            {
              title: '指标',
              render: (_, r) => (
                <span>
                  {r.metric_name} <Typography.Text type="secondary">（{r.metric_code}）</Typography.Text>
                </span>
              ),
            },
            { title: '类型', dataIndex: 'metric_type', width: 100, render: (v) => <Tag color={TYPE_COLORS[v]}>{TYPE_LABELS[v as keyof typeof TYPE_LABELS]}</Tag> },
            {
              title: '语义',
              dataIndex: 'semantic_type',
              width: 90,
              render: (v) => (v === 'stock' ? <Tag color="orange">存量</Tag> : <Tag color="cyan">流量</Tag>),
            },
            { title: '基准月份', dataIndex: 'base_month', width: 100 },
            { title: '月累计 MTD', dataIndex: 'mtd', width: 140, render: (v, r) => fmtNum(v, r.unit, 2) },
            { title: '季累计 QTD', dataIndex: 'qtd', width: 140, render: (v, r) => fmtNum(v, r.unit, 2) },
            { title: '年累计 YTD', dataIndex: 'ytd', width: 140, render: (v, r) => fmtNum(v, r.unit, 2) },
            { title: '计算时间', dataIndex: 'computed_at', width: 170, render: (v) => v?.slice(0, 19).replace('T', ' ') },
          ]}
        />
      </div>
    </div>
  );
}
