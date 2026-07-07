'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined, SyncOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

const FTYPE_META: Record<string, { label: string; color: string }> = {
  time: { label: '时间', color: 'orange' },
  dimension: { label: '维度', color: 'blue' },
  measure: { label: '度量', color: 'green' },
};

export default function ModelsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [datasources, setDatasources] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [tables, setTables] = useState<string[]>([]);
  const [detectedFields, setDetectedFields] = useState<any[]>([]);
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/models').then(setRows);
    api<any[]>('/api/datasources').then(setDatasources);
  }, []);

  useEffect(load, [load]);

  const loadTables = async (dsId: number) => {
    setTables([]);
    try {
      setTables(await api<string[]>(`/api/datasources/${dsId}/tables`));
    } catch (e) {
      message.warning(`获取表列表失败：${(e as Error).message}，可手动输入表名`);
    }
  };

  const register = async () => {
    try {
      const values = await form.validateFields();
      const r = await api<{ fields: any[] }>('/api/models', { method: 'POST', body: JSON.stringify(values) });
      message.success(`来源表已注册，自动检测到 ${r.fields.length} 个字段`);
      setOpen(false);
      form.resetFields();
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const refresh = async (r: any) => {
    try {
      const fields = await api<any[]>(`/api/models/${r.id}/refresh`, { method: 'POST' });
      message.success(`字段已刷新，共 ${fields.length} 个字段`);
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    try {
      await api(`/api/models/${r.id}`, { method: 'DELETE' });
      message.success('已删除');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const detectPreview = async () => {
    const dsId = form.getFieldValue('datasource_id');
    const table = form.getFieldValue('table_name');
    if (!dsId || !table) return;
    try {
      // 借用注册接口的探测逻辑前置演示：直接调 tables 已有则试探字段
      setDetectedFields([]);
    } catch {}
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <Typography.Title level={5} style={{ margin: 0 }}>
            来源表管理
          </Typography.Title>
          <Typography.Text type="secondary">注册数据来源表，系统自动连接数据源检测字段（数值型自动标记可聚合）</Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          注册来源表
        </Button>
      </div>
      <Table
        rowKey="id"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '来源表', dataIndex: 'name', width: 200, render: (v, r) => (
            <span>
              {v} <Typography.Text type="secondary">（{r.code}）</Typography.Text>
            </span>
          ) },
          { title: '物理表', dataIndex: 'table_name', width: 160, render: (v) => <Typography.Text code>{v}</Typography.Text> },
          {
            title: '数据源',
            dataIndex: 'datasource_id',
            width: 170,
            render: (v) => datasources.find((d) => d.id === v)?.name || v,
          },
          { title: '时间字段', dataIndex: 'time_field', width: 130, render: (v) => (v ? <Typography.Text code>{v}</Typography.Text> : <Tag>维度表</Tag>) },
          { title: '字段数', width: 80, render: (_, r) => r.fields.length },
          { title: '说明', dataIndex: 'description', ellipsis: true },
          {
            title: '操作',
            width: 180,
            render: (_, r) => (
              <Space size="small">
                <Button size="small" icon={<SyncOutlined />} onClick={() => refresh(r)}>
                  刷新字段
                </Button>
                <Popconfirm title="确认删除该来源表？" onConfirm={() => del(r)}>
                  <a style={{ color: '#ff4d4f' }}>删除</a>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
        expandable={{
          expandedRowRender: (r) => (
            <Table
              rowKey="name"
              size="small"
              dataSource={r.fields}
              pagination={false}
              columns={[
                { title: '字段名', dataIndex: 'name', width: 160, render: (v) => <Typography.Text code>{v}</Typography.Text> },
                { title: '中文名', dataIndex: 'label', width: 160 },
                { title: '数据类型', dataIndex: 'dataType', width: 130 },
                {
                  title: '可聚合',
                  dataIndex: 'aggregatable',
                  width: 90,
                  render: (v) => (v ? <Tag color="green">是</Tag> : <Tag>否</Tag>),
                },
                {
                  title: '语义标注',
                  dataIndex: 'ftype',
                  width: 100,
                  render: (v) => (v ? <Tag color={FTYPE_META[v]?.color}>{FTYPE_META[v]?.label}</Tag> : '-'),
                },
              ]}
            />
          ),
        }}
      />
      <Modal title="注册来源表（字段自动检测）" open={open} onOk={register} onCancel={() => setOpen(false)} okText="注册并检测字段" destroyOnClose>
        <Form form={form} labelCol={{ span: 6 }}>
          <Form.Item label="数据源" name="datasource_id" rules={[{ required: true, message: '请选择数据源' }]}>
            <Select options={datasources.map((d) => ({ label: d.name, value: d.id }))} onChange={loadTables} />
          </Form.Item>
          <Form.Item label="表名" name="table_name" rules={[{ required: true, message: '请选择或输入表名' }]}>
            <Select
              showSearch
              allowClear
              placeholder="从数据源中选取或直接输入"
              options={tables.map((t) => ({ label: t, value: t }))}
              onChange={detectPreview}
              popupMatchSelectWidth={false}
              mode={undefined}
              // 支持自由输入
              onSearch={(v) => v && form.setFieldValue('table_name', v)}
            />
          </Form.Item>
          <Form.Item label="表编码" name="code" rules={[{ required: true }, { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母数字下划线' }]}>
            <Input placeholder="如 m_orders" />
          </Form.Item>
          <Form.Item label="表名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="如 订单事实表" />
          </Form.Item>
          <Form.Item label="时间字段" name="time_field" tooltip="用于时间筛选的字段名；维度表可留空">
            <Input placeholder="如 order_date" />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
