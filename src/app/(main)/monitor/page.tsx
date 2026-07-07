'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Form, InputNumber, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

const COND_LABELS: Record<string, string> = {
  gt: '当前值 > 阈值',
  lt: '当前值 < 阈值',
  yoy_up: '同比上升超过 N%',
  yoy_down: '同比下降超过 N%',
};

export default function MonitorPage() {
  const [rules, setRules] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/alerts/rules').then(setRules);
    api<any[]>('/api/alerts/records').then(setRecords);
  }, []);

  useEffect(() => {
    load();
    api<any[]>('/api/metrics?market=1').then(setMetrics);
    api('/api/auth/me').then(setMe);
  }, [load]);

  const isDev = me?.role === 'admin' || me?.role === 'developer';

  const runCheck = async () => {
    setChecking(true);
    try {
      const r = await api<{ checked: number; triggered: number }>('/api/alerts/check', { method: 'POST' });
      message.success(`检测完成：共检查 ${r.checked} 条规则，触发 ${r.triggered} 条预警`);
      load();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setChecking(false);
    }
  };

  const create = async () => {
    try {
      const values = await form.validateFields();
      await api('/api/alerts/rules', { method: 'POST', body: JSON.stringify(values) });
      message.success('预警规则已创建');
      setOpen(false);
      form.resetFields();
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const toggle = async (r: any, enabled: boolean) => {
    await api(`/api/alerts/rules/${r.id}`, { method: 'PUT', body: JSON.stringify({ enabled }) });
    load();
  };

  const del = async (r: any) => {
    await api(`/api/alerts/rules/${r.id}`, { method: 'DELETE' });
    message.success('已删除');
    load();
  };

  return (
    <div>
      <div className="page-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
          <Typography.Title level={5} style={{ margin: 0 }}>
            预警规则
          </Typography.Title>
          <Space>
            <Button icon={<ThunderboltOutlined />} onClick={runCheck} loading={checking}>
              立即检测
            </Button>
            {isDev && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
                新建规则
              </Button>
            )}
          </Space>
        </div>
        <Table
          rowKey="id"
          size="middle"
          dataSource={rules}
          pagination={false}
          columns={[
            { title: '规则名称', dataIndex: 'name' },
            {
              title: '监控指标',
              render: (_, r) => (
                <span>
                  {r.metric_name} <Typography.Text type="secondary">（{r.metric_code}）</Typography.Text>
                </span>
              ),
            },
            { title: '预警条件', dataIndex: 'condition', render: (v) => COND_LABELS[v] },
            { title: '阈值', dataIndex: 'threshold', width: 100, render: (v, r) => `${v}${['yoy_up', 'yoy_down'].includes(r.condition) ? '%' : r.unit || ''}` },
            ...(isDev
              ? [
                  {
                    title: '启用',
                    dataIndex: 'enabled',
                    width: 80,
                    render: (v: number, r: any) => <Switch checked={!!v} onChange={(c) => toggle(r, c)} />,
                  },
                  {
                    title: '操作',
                    width: 80,
                    render: (_: any, r: any) => (
                      <Popconfirm title="确认删除？" onConfirm={() => del(r)}>
                        <a style={{ color: '#ff4d4f' }}>删除</a>
                      </Popconfirm>
                    ),
                  },
                ]
              : [{ title: '状态', dataIndex: 'enabled', width: 80, render: (v: number) => (v ? <Tag color="success">启用</Tag> : <Tag>停用</Tag>) }]),
          ]}
        />
      </div>

      <div className="page-card">
        <Typography.Title level={5}>预警记录</Typography.Title>
        <Table
          rowKey="id"
          size="middle"
          dataSource={records}
          pagination={{ pageSize: 10 }}
          columns={[
            {
              title: '级别',
              dataIndex: 'level',
              width: 90,
              render: (v) => (v === 'critical' ? <Tag color="error">严重</Tag> : <Tag color="warning">警告</Tag>),
            },
            { title: '预警内容', dataIndex: 'message' },
            { title: '规则', dataIndex: 'rule_name', width: 220 },
            { title: '触发时间', dataIndex: 'triggered_at', width: 170, render: (v) => v?.slice(0, 19).replace('T', ' ') },
          ]}
        />
      </div>

      <Modal title="新建预警规则" open={open} onOk={create} onCancel={() => setOpen(false)} okText="保存">
        <Form form={form} labelCol={{ span: 5 }} initialValues={{ condition: 'yoy_down' }}>
          <Form.Item label="规则名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
            <Input placeholder="如 销售额同比下滑预警" />
          </Form.Item>
          <Form.Item label="监控指标" name="metric_id" rules={[{ required: true, message: '请选择指标' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={metrics.map((m) => ({ label: `${m.name}（${m.code}）`, value: m.id }))}
            />
          </Form.Item>
          <Form.Item label="预警条件" name="condition" rules={[{ required: true }]}>
            <Select options={Object.entries(COND_LABELS).map(([v, l]) => ({ label: l, value: v }))} />
          </Form.Item>
          <Form.Item label="阈值" name="threshold" rules={[{ required: true, message: '请输入阈值' }]}>
            <InputNumber style={{ width: 200 }} placeholder="同比类填百分比数值，如 10" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
