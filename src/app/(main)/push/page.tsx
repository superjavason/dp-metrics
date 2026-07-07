'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DatePicker, Drawer, Form, Input, Modal, Popconfirm, Radio, Select, Space, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined, SendOutlined, EyeOutlined, InboxOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '@/lib/client';

export default function PushPage() {
  const [configs, setConfigs] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [inbox, setInbox] = useState<any[] | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [pushing, setPushing] = useState<number | null>(null);
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/push').then(setConfigs);
    api<any[]>('/api/push/logs').then(setLogs);
  }, []);

  useEffect(() => {
    load();
    api<any[]>('/api/metrics?market=1').then(setMetrics);
  }, [load]);

  const save = async () => {
    try {
      const values = await form.validateFields();
      // 记录映射：按选中指标自动生成默认记录ID（可在编辑中调整）
      const record_mapping: Record<string, string> = {};
      for (const code of values.metric_codes) {
        record_mapping[code] = editing?.record_mapping?.[code] || `rec_${code}`;
      }
      const payload = {
        ...values,
        base_month: dayjs(values.base_month).format('YYYY-MM'),
        record_mapping,
        field_mapping: { mtd: 'fld_mtd', qtd: 'fld_qtd', ytd: 'fld_ytd' },
      };
      if (editing) {
        await api(`/api/push/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        message.success('推送配置已更新');
      } else {
        await api('/api/push', { method: 'POST', body: JSON.stringify(payload) });
        message.success('推送配置已创建');
      }
      setOpen(false);
      setEditing(null);
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const execute = async (r: any) => {
    setPushing(r.id);
    try {
      const res = await api<{ status: string; message: string }>(`/api/push/${r.id}/execute`, { method: 'POST', body: JSON.stringify({}) });
      if (res.status === 'success') message.success(res.message);
      else message.error(res.message);
      load();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setPushing(null);
    }
  };

  const doPreview = async (r: any) => {
    try {
      setPreview({ name: r.name, ...(await api(`/api/push/${r.id}/preview`, { method: 'POST', body: JSON.stringify({}) })) });
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    await api(`/api/push/${r.id}`, { method: 'DELETE' });
    message.success('已删除');
    load();
  };

  const viewInbox = async () => {
    setInbox(await api<any[]>('/api/mock/webhook'));
  };

  return (
    <div>
      <div className="page-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <Typography.Title level={5} style={{ margin: 0 }}>
              企微智能表格推送
            </Typography.Title>
            <Typography.Text type="secondary">
              将指标实例数据（MTD/QTD/YTD）通过 Webhook 推送至企业微信智能表格。实例缺失自动计算，失败自动重试3次，覆盖更新保证幂等。
            </Typography.Text>
          </div>
          <Space>
            <Button icon={<InboxOutlined />} onClick={viewInbox}>
              Mock 表格收件箱
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditing(null);
                form.resetFields();
                form.setFieldsValue({
                  trigger_type: 'manual',
                  base_month: dayjs().subtract(1, 'month'),
                  webhook_url: 'http://localhost:3100/api/mock/webhook',
                });
                setOpen(true);
              }}
            >
              新建推送配置
            </Button>
          </Space>
        </div>
        <Table
          rowKey="id"
          size="middle"
          dataSource={configs}
          pagination={false}
          columns={[
            {
              title: '配置',
              render: (_, r) => (
                <span>
                  {r.name} <Typography.Text type="secondary">（{r.code}）</Typography.Text>
                </span>
              ),
            },
            { title: '指标', width: 240, render: (_, r) => r.metric_codes.map((c: string) => <Tag key={c}>{c}</Tag>) },
            { title: '基准月份', dataIndex: 'base_month', width: 100 },
            {
              title: '触发方式',
              dataIndex: 'trigger_type',
              width: 110,
              render: (v, r) =>
                v === 'scheduled' ? (
                  <Tag color="purple">定时{r.task ? `（每月${r.task.day}日 ${r.task.time}）` : ''}</Tag>
                ) : (
                  <Tag>手动</Tag>
                ),
            },
            { title: 'Webhook', dataIndex: 'webhook_url', ellipsis: true },
            {
              title: '操作',
              width: 280,
              render: (_, r) => (
                <Space size="small">
                  <Button size="small" icon={<EyeOutlined />} onClick={() => doPreview(r)}>
                    预览
                  </Button>
                  <Button size="small" type="primary" icon={<SendOutlined />} loading={pushing === r.id} onClick={() => execute(r)}>
                    立即推送
                  </Button>
                  <a
                    onClick={() => {
                      setEditing(r);
                      form.setFieldsValue({ ...r, base_month: dayjs(r.base_month + '-01') });
                      setOpen(true);
                    }}
                  >
                    编辑
                  </a>
                  <Popconfirm title="确认删除？" onConfirm={() => del(r)}>
                    <a style={{ color: '#ff4d4f' }}>删除</a>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </div>

      <div className="page-card">
        <Typography.Title level={5}>推送历史</Typography.Title>
        <Table
          rowKey="id"
          size="small"
          dataSource={logs}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: '配置', dataIndex: 'config_name', width: 180 },
            { title: '基准月份', dataIndex: 'base_month', width: 100 },
            {
              title: '状态',
              dataIndex: 'status',
              width: 90,
              render: (v) => (v === 'success' ? <Tag color="success">成功</Tag> : <Tag color="error">失败</Tag>),
            },
            { title: '尝试次数', dataIndex: 'attempts', width: 90 },
            { title: '信息', dataIndex: 'message', ellipsis: true },
            { title: '推送时间', dataIndex: 'pushed_at', width: 170, render: (v) => v?.slice(0, 19).replace('T', ' ') },
          ]}
        />
      </div>

      <Modal title={editing ? `编辑推送配置：${editing.name}` : '新建推送配置'} open={open} onOk={save} onCancel={() => setOpen(false)} okText="保存" width={620} destroyOnClose>
        <Form form={form} labelCol={{ span: 6 }}>
          {!editing && (
            <Form.Item label="编码" name="code" rules={[{ required: true }, { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母数字下划线' }]}>
              <Input placeholder="如 push_weekly" />
            </Form.Item>
          )}
          <Form.Item label="配置名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="如 月度经营数据推送" />
          </Form.Item>
          <Form.Item label="推送指标" name="metric_codes" rules={[{ required: true, message: '请选择指标' }]} tooltip="每个指标对应智能表格中的一行记录">
            <Select mode="multiple" optionFilterProp="label" options={metrics.map((m) => ({ label: `${m.name}（${m.code}）`, value: m.code }))} />
          </Form.Item>
          <Form.Item label="基准月份" name="base_month" rules={[{ required: true }]}>
            <DatePicker picker="month" allowClear={false} />
          </Form.Item>
          <Form.Item label="Webhook地址" name="webhook_url" rules={[{ required: true }]} tooltip="智能表格工作表的 Webhook 地址；演示可用内置 Mock 地址">
            <Input />
          </Form.Item>
          <Form.Item label="触发方式" name="trigger_type">
            <Radio.Group
              options={[
                { label: '手动', value: 'manual' },
                { label: '定时（每月1日 09:00）', value: 'scheduled' },
              ]}
            />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Typography.Paragraph type="secondary" style={{ marginLeft: 24 }}>
            字段映射：MTD→fld_mtd、QTD→fld_qtd、YTD→fld_ytd（每个周期值对应一个字段列）；记录映射默认 rec_指标编码。
          </Typography.Paragraph>
        </Form>
      </Modal>

      <Drawer title={`推送预览：${preview?.name || ''}`} open={!!preview} onClose={() => setPreview(null)} width={720}>
        {preview && (
          <>
            {preview.warnings?.length > 0 && (
              <Typography.Paragraph type="warning">警告：{preview.warnings.join('；')}</Typography.Paragraph>
            )}
            <pre style={{ background: '#f6f8fa', padding: 12, borderRadius: 8, whiteSpace: 'pre-wrap' }}>
              {JSON.stringify(preview.payload, null, 2)}
            </pre>
          </>
        )}
      </Drawer>

      <Drawer title="Mock 智能表格收件箱（已接收的推送）" open={!!inbox} onClose={() => setInbox(null)} width={720}>
        {(inbox || []).map((r) => (
          <div key={r.id} style={{ marginBottom: 16 }}>
            <Tag color="blue">{r.received_at?.slice(0, 19).replace('T', ' ')}</Tag>
            <pre style={{ background: '#f6f8fa', padding: 12, borderRadius: 8, whiteSpace: 'pre-wrap', marginTop: 8 }}>
              {JSON.stringify(r.payload, null, 2)}
            </pre>
          </div>
        ))}
        {inbox && inbox.length === 0 && <Typography.Text type="secondary">暂无接收记录，先执行一次推送试试</Typography.Text>}
      </Drawer>
    </div>
  );
}
