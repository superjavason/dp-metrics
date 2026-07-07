'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Descriptions,
  Modal,
  Input,
  Radio,
  Select,
  Space,
  Spin,
  Tabs,
  Tag,
  Typography,
  message,
  Alert,
} from 'antd';
import { StarFilled, StarOutlined, ArrowLeftOutlined, LockOutlined } from '@ant-design/icons';
import { useParams, useRouter } from 'next/navigation';
import EChart from '@/components/EChart';
import LineageGraph from '@/components/LineageGraph';
import { api, fmtNum, rateText } from '@/lib/client';
import { STATUS_LABELS, TYPE_LABELS, SEMANTIC_LABELS, FILTER_OP_LABELS } from '@/lib/types';

const TYPE_COLORS: Record<string, string> = { atomic: 'blue', derived: 'green', composite: 'purple' };

// 过滤条件树 → 可读文本
function filterTreeText(node: any): string {
  if (!node) return '无';
  if (node.logic) {
    const parts = (node.children || []).map(filterTreeText);
    return parts.length ? `(${parts.join(node.logic === 'AND' ? ' 且 ' : ' 或 ')})` : '无';
  }
  const op = FILTER_OP_LABELS[node.operator as keyof typeof FILTER_OP_LABELS] || node.operator;
  return `${node.field} ${op}${node.value !== undefined && node.value !== '' ? ` ${node.value}` : ''}`;
}

export default function MetricDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = Number(params.id);
  const [detail, setDetail] = useState<any>(null);
  const [snapshot, setSnapshot] = useState<any>(null);
  const [trend, setTrend] = useState<any>(null);
  const [dims, setDims] = useState<any[]>([]);
  const [groupDim, setGroupDim] = useState<string | undefined>();
  const [grain, setGrain] = useState<'day' | 'month'>('day');
  const [applyOpen, setApplyOpen] = useState(false);
  const [applyReason, setApplyReason] = useState('');

  const load = useCallback(() => {
    api(`/api/metrics/${id}`).then(setDetail).catch((e) => message.error(e.message));
  }, [id]);

  useEffect(() => {
    load();
    api('/api/dimensions').then(setDims).catch(() => {});
  }, [load]);

  useEffect(() => {
    if (!detail || !detail.accessible) return;
    api('/api/metrics/snapshots', { method: 'POST', body: JSON.stringify({ codes: [detail.code] }) })
      .then((s: any) => setSnapshot(s[detail.code]))
      .catch(() => {});
  }, [detail]);

  useEffect(() => {
    if (!detail || !detail.accessible) return;
    const end = new Date();
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    if (grain === 'day') start.setDate(start.getDate() - 29);
    else start.setFullYear(start.getFullYear() - 1);
    const f = (d: Date) => d.toISOString().slice(0, 10);
    api('/api/query', {
      method: 'POST',
      body: JSON.stringify({
        codes: [detail.code],
        dimensions: groupDim ? [groupDim] : [],
        startDate: f(start),
        endDate: f(end),
        grain,
      }),
    })
      .then(setTrend)
      .catch((e) => message.error(e.message));
  }, [detail, groupDim, grain]);

  if (!detail) return <Spin style={{ display: 'block', margin: '100px auto' }} size="large" />;

  const yoy = rateText(snapshot?.yoy);
  const mom = rateText(snapshot?.mom);

  const trendOption = () => {
    if (!trend) return {};
    const times = Array.from(new Set(trend.rows.map((r: any) => r._time))).sort();
    let series: any[];
    if (groupDim) {
      const groups = Array.from(new Set(trend.rows.map((r: any) => r[groupDim])));
      series = groups.map((g) => ({
        name: g,
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: times.map((t) => {
          const row = trend.rows.find((r: any) => r._time === t && r[groupDim] === g);
          return row ? row[detail.code] : null;
        }),
      }));
    } else {
      series = [
        {
          name: detail.name,
          type: 'line',
          smooth: true,
          showSymbol: false,
          areaStyle: { opacity: 0.08 },
          data: times.map((t) => trend.rows.find((r: any) => r._time === t)?.[detail.code] ?? null),
        },
      ];
    }
    return {
      tooltip: { trigger: 'axis' },
      legend: groupDim ? { top: 0 } : undefined,
      grid: { left: 60, right: 20, top: groupDim ? 40 : 20, bottom: 30 },
      xAxis: { type: 'category', data: times },
      yAxis: { type: 'value' },
      series,
    } as any;
  };

  const apiExample = `curl -X POST http://localhost:3100/api/open/v1/query \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: <你的APIKey>" \\
  -d '{
    "codes": ["${detail.code}"],
    "dimensions": ["region"],
    "startDate": "2026-06-01",
    "endDate": "2026-06-30",
    "grain": "total"
  }'`;

  const applyAccess = async () => {
    try {
      await api('/api/approvals', { method: 'POST', body: JSON.stringify({ metric_id: detail.id, reason: applyReason }) });
      message.success('权限申请已提交，等待管理员审批');
      setApplyOpen(false);
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const toggleFav = async () => {
    const r = await api<{ favorite: boolean }>('/api/favorites', { method: 'POST', body: JSON.stringify({ metric_id: detail.id }) });
    setDetail({ ...detail, favorite: r.favorite });
  };

  return (
    <div>
      <div className="page-card" style={{ marginBottom: 16 }}>
        <Space size="middle" style={{ marginBottom: 12 }}>
          <Button icon={<ArrowLeftOutlined />} onClick={() => router.back()}>
            返回
          </Button>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {detail.name}
          </Typography.Title>
          <Tag color={TYPE_COLORS[detail.type]}>{TYPE_LABELS[detail.type as keyof typeof TYPE_LABELS]}</Tag>
          <Tag>{STATUS_LABELS[detail.status as keyof typeof STATUS_LABELS]}</Tag>
          {detail.visibility === 'restricted' && (
            <Tag color="orange">
              <LockOutlined /> 受限
            </Tag>
          )}
          <span onClick={toggleFav} style={{ cursor: 'pointer', fontSize: 18 }}>
            {detail.favorite ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined style={{ color: '#bbb' }} />}
          </span>
        </Space>

        {!detail.accessible && (
          <Alert
            type="warning"
            showIcon
            message="该指标为受限指标，您暂无查看数据的权限"
            action={
              detail.access_pending ? (
                <Tag color="processing">申请审批中</Tag>
              ) : (
                <Button size="small" type="primary" onClick={() => setApplyOpen(true)}>
                  申请权限
                </Button>
              )
            }
            style={{ marginBottom: 12 }}
          />
        )}

        {detail.accessible && (
          <Space size={48} style={{ marginBottom: 8 }}>
            <div>
              <Typography.Text type="secondary">当前值（{snapshot ? `${snapshot.window.start} ~ ${snapshot.window.end}` : '...'}）</Typography.Text>
              <div style={{ fontSize: 30, fontWeight: 600 }}>{snapshot ? fmtNum(snapshot.value, detail.unit, detail.decimals) : <Spin size="small" />}</div>
            </div>
            <div>
              <Typography.Text type="secondary">同比</Typography.Text>
              <div style={{ fontSize: 22, color: yoy.color }}>{yoy.text}</div>
            </div>
            <div>
              <Typography.Text type="secondary">环比</Typography.Text>
              <div style={{ fontSize: 22, color: mom.color }}>{mom.text}</div>
            </div>
          </Space>
        )}
      </div>

      <div className="page-card">
        <Tabs
          items={[
            {
              key: 'trend',
              label: '趋势分析',
              children: !detail.accessible ? (
                <Alert type="info" message="申请权限通过后可查看数据" />
              ) : (
                <div>
                  <Space style={{ marginBottom: 12 }}>
                    <Radio.Group value={grain} onChange={(e) => setGrain(e.target.value)} optionType="button" buttonStyle="solid">
                      <Radio value="day">近30天(日)</Radio>
                      <Radio value="month">近1年(月)</Radio>
                    </Radio.Group>
                    <Select
                      placeholder="按维度分组"
                      allowClear
                      style={{ width: 160 }}
                      value={groupDim}
                      onChange={setGroupDim}
                      options={dims.map((d) => ({ label: d.name, value: d.code }))}
                    />
                  </Space>
                  {trend ? <EChart option={trendOption()} height={360} /> : <Spin style={{ display: 'block', margin: '60px auto' }} />}
                </div>
              ),
            },
            {
              key: 'info',
              label: '口径定义',
              children: (
                <Descriptions column={2} bordered size="small">
                  <Descriptions.Item label="指标编码">{detail.code}</Descriptions.Item>
                  <Descriptions.Item label="指标别名">{detail.alias || '-'}</Descriptions.Item>
                  <Descriptions.Item label="指标类型">{TYPE_LABELS[detail.type as keyof typeof TYPE_LABELS]}</Descriptions.Item>
                  <Descriptions.Item label="所属目录">{detail.catalog_name || '-'}</Descriptions.Item>
                  <Descriptions.Item label="单位">{detail.unit || '-'}</Descriptions.Item>
                  <Descriptions.Item label="负责人">{detail.owner || '-'}</Descriptions.Item>
                  {detail.type === 'atomic' && (
                    <>
                      <Descriptions.Item label="数据模型">{detail.model_name}</Descriptions.Item>
                      <Descriptions.Item label="计算逻辑">
                        {detail.agg === 'EXPR' ? detail.measure_expr : `${detail.agg}(${detail.measure_expr})`}
                      </Descriptions.Item>
                    </>
                  )}
                  {detail.type === 'derived' && (
                    <>
                      <Descriptions.Item label="基础指标">
                        {detail.parent_name}（{detail.parent_code}）{detail.parent_type === 'derived' && <Tag color="green">链式派生</Tag>}
                      </Descriptions.Item>
                      <Descriptions.Item label="时间窗口">{detail.window_name}</Descriptions.Item>
                      <Descriptions.Item label="过滤条件" span={2}>
                        <Typography.Text code>{filterTreeText(detail.filter_tree)}</Typography.Text>
                      </Descriptions.Item>
                    </>
                  )}
                  {detail.type === 'composite' && (
                    <>
                      <Descriptions.Item label="计算公式">
                        <Typography.Text code>{detail.formula}</Typography.Text>
                      </Descriptions.Item>
                      <Descriptions.Item label="时间窗口">{detail.window_name}</Descriptions.Item>
                    </>
                  )}
                  <Descriptions.Item label="语义类型">
                    {SEMANTIC_LABELS[detail.semantic_type as keyof typeof SEMANTIC_LABELS] || detail.semantic_type}
                  </Descriptions.Item>
                  {detail.manual_adjusted ? (
                    <Descriptions.Item label="查询逻辑">
                      <Tag color="orange">已手动调整</Tag>
                    </Descriptions.Item>
                  ) : (
                    <Descriptions.Item label="查询逻辑">自动生成</Descriptions.Item>
                  )}
                  <Descriptions.Item label="业务口径说明" span={2}>
                    {detail.description || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="创建时间">{detail.created_at?.slice(0, 19).replace('T', ' ')}</Descriptions.Item>
                  <Descriptions.Item label="更新时间">{detail.updated_at?.slice(0, 19).replace('T', ' ')}</Descriptions.Item>
                </Descriptions>
              ),
            },
            {
              key: 'lineage',
              label: '血缘分析',
              children: <LineageGraph metricId={detail.id} />,
            },
            {
              key: 'api',
              label: 'API 调用',
              children: (
                <div>
                  <Typography.Paragraph>
                    通过开放 API 查询该指标（需要在「治理中心 → API 服务」创建 API Key）：
                  </Typography.Paragraph>
                  <pre style={{ background: '#f6f8fa', padding: 16, borderRadius: 8, overflow: 'auto' }}>{apiExample}</pre>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal title="申请指标查看权限" open={applyOpen} onOk={applyAccess} onCancel={() => setApplyOpen(false)} okText="提交申请">
        <Typography.Paragraph type="secondary">
          指标「{detail.name}」为受限指标，提交申请后由管理员审批。
        </Typography.Paragraph>
        <Input.TextArea rows={3} placeholder="申请原因（选填）" value={applyReason} onChange={(e) => setApplyReason(e.target.value)} />
      </Modal>
    </div>
  );
}
