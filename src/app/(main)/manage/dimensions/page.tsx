'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input, Modal, Popconfirm, Radio, Select, Space, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function DimensionsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [mode, setMode] = useState<'direct' | 'joined'>('direct');
  const [dimModelId, setDimModelId] = useState<number | undefined>();
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/dimensions').then(setRows);
    api<any[]>('/api/models').then(setModels);
  }, []);

  useEffect(load, [load]);

  const factModel = models.find((m) => m.time_field); // 事实表（演示取第一个含时间字段的表）
  const factFields = (factModel?.fields || []).filter((f: any) => !f.aggregatable);
  const dimModel = models.find((m) => m.id === dimModelId);
  const dimFields = dimModel?.fields || [];

  const save = async () => {
    try {
      const values = await form.validateFields();
      if (editing) {
        await api(`/api/dimensions/${editing.code}`, { method: 'PUT', body: JSON.stringify(values) });
        message.success('维度已更新');
      } else {
        const payload = mode === 'direct' ? { ...values, dim_model_id: null, fact_key: null, dim_key: null } : values;
        await api('/api/dimensions', { method: 'POST', body: JSON.stringify(payload) });
        message.success('维度已创建');
      }
      setOpen(false);
      setEditing(null);
      form.resetFields();
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    try {
      await api(`/api/dimensions/${r.code}`, { method: 'DELETE' });
      message.success('已删除');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <Typography.Title level={5} style={{ margin: 0 }}>
            维度管理
          </Typography.Title>
          <Typography.Text type="secondary">支持直接引用事实表字段，或注册维度表后通过表关联引用（外键 JOIN）</Typography.Text>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(null);
            setMode('direct');
            form.resetFields();
            setOpen(true);
          }}
        >
          新建维度
        </Button>
      </div>
      <Table
        rowKey="id"
        size="middle"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '维度编码', dataIndex: 'code', width: 130 },
          { title: '维度名称', dataIndex: 'name', width: 130 },
          { title: '字段', dataIndex: 'field', width: 140, render: (v) => <Typography.Text code>{v}</Typography.Text> },
          {
            title: '关联方式',
            width: 240,
            render: (_, r) =>
              r.dim_model_id ? (
                <Tag color="purple">
                  表关联：{r.dim_model_name}（{r.fact_key} → {r.dim_key}）
                </Tag>
              ) : (
                <Tag color="blue">直接引用事实表字段</Tag>
              ),
          },
          { title: '说明', dataIndex: 'description', ellipsis: true },
          {
            title: '操作',
            width: 130,
            render: (_, r) => (
              <Space size="small">
                <a
                  onClick={() => {
                    setEditing(r);
                    form.setFieldsValue(r);
                    setOpen(true);
                  }}
                >
                  编辑
                </a>
                <Popconfirm title="确认删除该维度？" onConfirm={() => del(r)}>
                  <a style={{ color: '#ff4d4f' }}>删除</a>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal title={editing ? `编辑维度：${editing.name}` : '新建维度'} open={open} onOk={save} onCancel={() => setOpen(false)} okText="保存" destroyOnClose>
        <Form form={form} labelCol={{ span: 6 }}>
          {!editing && (
            <>
              <Form.Item label="关联方式">
                <Radio.Group
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  options={[
                    { label: '直接引用', value: 'direct' },
                    { label: '维度表关联', value: 'joined' },
                  ]}
                  optionType="button"
                />
              </Form.Item>
              <Form.Item label="维度编码" name="code" rules={[{ required: true }, { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母数字下划线' }]}>
                <Input placeholder="如 city" />
              </Form.Item>
            </>
          )}
          <Form.Item label="维度名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="如 城市" />
          </Form.Item>
          {!editing && mode === 'direct' && (
            <Form.Item label="事实表字段" name="field" rules={[{ required: true, message: '请选择字段' }]}>
              <Select options={factFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))} />
            </Form.Item>
          )}
          {!editing && mode === 'joined' && (
            <>
              <Form.Item label="维度表" name="dim_model_id" rules={[{ required: true, message: '请选择维度表' }]}>
                <Select
                  onChange={(v) => setDimModelId(v)}
                  options={models.map((m) => ({ label: `${m.name}（${m.table_name}）`, value: m.id }))}
                />
              </Form.Item>
              <Form.Item label="维度字段" name="field" rules={[{ required: true, message: '请选择字段' }]}>
                <Select options={dimFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))} />
              </Form.Item>
              <Form.Item label="事实表外键" name="fact_key" rules={[{ required: true, message: '请选择外键' }]}>
                <Select options={factFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))} />
              </Form.Item>
              <Form.Item label="维度表主键" name="dim_key" rules={[{ required: true, message: '请选择主键' }]}>
                <Select options={dimFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))} />
              </Form.Item>
            </>
          )}
          <Form.Item label="说明" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
