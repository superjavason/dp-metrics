'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Drawer, Input, Popconfirm, Select, Space, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { useRouter } from 'next/navigation';
import MetricFormModal from '@/components/MetricFormModal';
import { api } from '@/lib/client';
import { STATUS_LABELS, TYPE_LABELS } from '@/lib/types';

const STATUS_COLORS: Record<string, string> = { draft: 'default', pending: 'processing', published: 'success', offline: 'warning' };
const TYPE_COLORS: Record<string, string> = { atomic: 'blue', derived: 'green', composite: 'purple' };

export default function ManageMetricsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string | undefined>();
  const [type, setType] = useState<string | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [me, setMe] = useState<any>(null);
  const [sqlPreview, setSqlPreview] = useState<any>(null);
  const router = useRouter();

  const previewSql = async (r: any) => {
    try {
      const res = await api<any>(`/api/metrics/${r.id}/preview`);
      setSqlPreview({ name: r.name, ...res });
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const load = useCallback(() => {
    setLoading(true);
    const sp = new URLSearchParams();
    if (keyword) sp.set('keyword', keyword);
    if (status) sp.set('status', status);
    if (type) sp.set('type', type);
    api<any[]>(`/api/metrics?${sp.toString()}`)
      .then(setRows)
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, [keyword, status, type]);

  useEffect(() => {
    load();
    api('/api/auth/me').then(setMe);
  }, [load]);

  const submit = async (r: any) => {
    try {
      await api(`/api/metrics/${r.id}/submit`, { method: 'POST', body: JSON.stringify({}) });
      message.success('已提交发布审批');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const setMetricStatus = async (r: any, s: string) => {
    try {
      await api(`/api/metrics/${r.id}/status`, { method: 'POST', body: JSON.stringify({ status: s }) });
      message.success('状态已更新');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    try {
      await api(`/api/metrics/${r.id}`, { method: 'DELETE' });
      message.success('已删除');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Space>
          <Typography.Title level={5} style={{ margin: 0 }}>
            指标管理
          </Typography.Title>
          <Input
            prefix={<SearchOutlined />}
            placeholder="搜索名称/编码"
            allowClear
            style={{ width: 220 }}
            onPressEnter={(e) => setKeyword((e.target as HTMLInputElement).value)}
            onChange={(e) => !e.target.value && setKeyword('')}
          />
          <Select
            placeholder="类型"
            allowClear
            style={{ width: 120 }}
            value={type}
            onChange={setType}
            options={Object.entries(TYPE_LABELS).map(([v, l]) => ({ label: l, value: v }))}
          />
          <Select
            placeholder="状态"
            allowClear
            style={{ width: 120 }}
            value={status}
            onChange={setStatus}
            options={Object.entries(STATUS_LABELS).map(([v, l]) => ({ label: l, value: v }))}
          />
        </Space>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          新建指标
        </Button>
      </div>
      <Table
        loading={loading}
        rowKey="id"
        size="middle"
        dataSource={rows}
        pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 个指标` }}
        columns={[
          {
            title: '指标名称',
            dataIndex: 'name',
            render: (v, r) => (
              <a onClick={() => router.push(`/metrics/${r.id}`)}>
                {v} <Typography.Text type="secondary">（{r.code}）</Typography.Text>
              </a>
            ),
          },
          { title: '类型', dataIndex: 'type', width: 100, render: (v) => <Tag color={TYPE_COLORS[v]}>{TYPE_LABELS[v as keyof typeof TYPE_LABELS]}</Tag> },
          { title: '状态', dataIndex: 'status', width: 100, render: (v) => <Tag color={STATUS_COLORS[v]}>{STATUS_LABELS[v as keyof typeof STATUS_LABELS]}</Tag> },
          { title: '可见性', dataIndex: 'visibility', width: 100, render: (v) => (v === 'public' ? '公开' : <Tag color="orange">受限</Tag>) },
          { title: '单位', dataIndex: 'unit', width: 70 },
          { title: '负责人', dataIndex: 'owner', width: 100 },
          { title: '更新时间', dataIndex: 'updated_at', width: 165, render: (v) => v?.slice(0, 19).replace('T', ' ') },
          {
            title: '操作',
            width: 260,
            render: (_, r) => (
              <Space size="small">
                <a
                  onClick={() => {
                    setEditing(r);
                    setModalOpen(true);
                  }}
                >
                  编辑
                </a>
                <a onClick={() => previewSql(r)}>预览SQL</a>
                {(r.status === 'draft' || r.status === 'offline') && <a onClick={() => submit(r)}>提交发布</a>}
                {me?.role === 'admin' && r.status === 'published' && (
                  <Popconfirm title="确认下线该指标？" onConfirm={() => setMetricStatus(r, 'offline')}>
                    <a>下线</a>
                  </Popconfirm>
                )}
                {r.status !== 'published' && (
                  <Popconfirm title="确认删除该指标？" onConfirm={() => del(r)}>
                    <a style={{ color: '#ff4d4f' }}>删除</a>
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]}
      />
      <MetricFormModal
        open={modalOpen}
        editing={editing}
        onClose={(refreshed) => {
          setModalOpen(false);
          if (refreshed) load();
        }}
      />
      <Drawer title={`计算逻辑预览：${sqlPreview?.name || ''}`} open={!!sqlPreview} onClose={() => setSqlPreview(null)} width={760}>
        {sqlPreview && (
          <>
            {sqlPreview.manual_adjusted ? (
              <>
                <Tag color="orange" style={{ marginBottom: 8 }}>已手动调整（自动生成不再覆盖）</Tag>
                <pre style={{ background: '#fffbe6', padding: 12, borderRadius: 8, whiteSpace: 'pre-wrap' }}>{sqlPreview.custom_sql}</pre>
              </>
            ) : (
              <Typography.Paragraph type="secondary">根据指标配置自动生成的查询逻辑（参数化绑定，仅允许查询）：</Typography.Paragraph>
            )}
            <pre style={{ background: '#f6f8fa', padding: 12, borderRadius: 8, whiteSpace: 'pre-wrap' }}>{(sqlPreview.sql || []).join('\n\n')}</pre>
            <Typography.Paragraph type="secondary">执行示例结果（近30天窗口）：</Typography.Paragraph>
            <pre style={{ background: '#f6f8fa', padding: 12, borderRadius: 8 }}>{JSON.stringify(sqlPreview.sample, null, 2)}</pre>
          </>
        )}
      </Drawer>
    </div>
  );
}
