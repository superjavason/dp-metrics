'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Input, Modal, Popconfirm, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function ApiServicePage() {
  const [keys, setKeys] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [me, setMe] = useState<any>(null);

  const load = useCallback(() => {
    api<any[]>('/api/apikeys').then(setKeys);
  }, []);

  useEffect(() => {
    load();
    api('/api/auth/me').then(setMe);
  }, [load]);

  const isDev = me?.role === 'admin' || me?.role === 'developer';

  const create = async () => {
    if (!name.trim()) {
      message.warning('请输入应用名称');
      return;
    }
    try {
      const r = await api<{ key: string }>('/api/apikeys', { method: 'POST', body: JSON.stringify({ name }) });
      Modal.success({ title: 'API Key 创建成功', content: <Typography.Text copyable code>{r.key}</Typography.Text> });
      setOpen(false);
      setName('');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    await api(`/api/apikeys/${r.id}`, { method: 'DELETE' });
    message.success('已删除');
    load();
  };

  const example = `curl -X POST http://localhost:3100/api/open/v1/query \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: <你的APIKey>" \\
  -d '{
    "codes": ["xse", "mll"],
    "dimensions": ["region"],
    "startDate": "2026-06-01",
    "endDate": "2026-06-30",
    "grain": "total"
  }'`;

  return (
    <div>
      <div className="page-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
          <Typography.Title level={5} style={{ margin: 0 }}>
            API Key 管理
          </Typography.Title>
          {isDev && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
              创建 API Key
            </Button>
          )}
        </div>
        <Table
          rowKey="id"
          size="middle"
          dataSource={keys}
          pagination={false}
          columns={[
            { title: '应用名称', dataIndex: 'name', width: 200 },
            { title: 'API Key', dataIndex: 'key', render: (v) => <Typography.Text copyable code>{v}</Typography.Text> },
            { title: '状态', dataIndex: 'enabled', width: 90, render: (v) => (v ? <Tag color="success">启用</Tag> : <Tag>禁用</Tag>) },
            { title: '创建时间', dataIndex: 'created_at', width: 170, render: (v) => v?.slice(0, 19).replace('T', ' ') },
            ...(isDev
              ? [
                  {
                    title: '操作',
                    width: 80,
                    render: (_: any, r: any) => (
                      <Popconfirm title="确认删除该 Key？" onConfirm={() => del(r)}>
                        <a style={{ color: '#ff4d4f' }}>删除</a>
                      </Popconfirm>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>

      <div className="page-card">
        <Typography.Title level={5}>开放 API 文档</Typography.Title>
        <Typography.Paragraph>
          <Typography.Text strong>接口：</Typography.Text> <Typography.Text code>POST /api/open/v1/query</Typography.Text>
          （请求头 <Typography.Text code>X-API-Key</Typography.Text> 鉴权，仅可查询已发布的公开指标）
        </Typography.Paragraph>
        <Typography.Paragraph>
          <Typography.Text strong>请求参数：</Typography.Text>
        </Typography.Paragraph>
        <Table
          size="small"
          rowKey="p"
          pagination={false}
          dataSource={[
            { p: 'codes', t: 'string[]', d: '指标编码列表（必填）' },
            { p: 'dimensions', t: 'string[]', d: '分组维度编码，如 ["region", "channel"]' },
            { p: 'startDate / endDate', t: 'string', d: '时间范围 YYYY-MM-DD，缺省为近30天' },
            { p: 'grain', t: 'string', d: 'day / week / month / year / total（汇总）' },
            { p: 'filters', t: 'object[]', d: '如 [{"dimension":"region","values":["华南"]}]' },
            { p: 'compare', t: 'string', d: 'yoy 同比 / mom 环比（仅 total 模式）' },
            { p: 'limit', t: 'number', d: 'TopN 限制（total 模式按第一个指标降序）' },
          ]}
          columns={[
            { title: '参数', dataIndex: 'p', width: 180, render: (v) => <Typography.Text code>{v}</Typography.Text> },
            { title: '类型', dataIndex: 't', width: 110 },
            { title: '说明', dataIndex: 'd' },
          ]}
        />
        <Typography.Paragraph style={{ marginTop: 16 }}>
          <Typography.Text strong>调用示例：</Typography.Text>
        </Typography.Paragraph>
        <pre style={{ background: '#f6f8fa', padding: 16, borderRadius: 8, overflow: 'auto' }}>{example}</pre>
      </div>

      <Modal title="创建 API Key" open={open} onOk={create} onCancel={() => setOpen(false)} okText="创建">
        <Input placeholder="应用名称，如 BI报表系统" value={name} onChange={(e) => setName(e.target.value)} />
      </Modal>
    </div>
  );
}
