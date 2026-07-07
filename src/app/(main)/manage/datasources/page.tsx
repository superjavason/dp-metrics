'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Form, Input, InputNumber, Modal, Popconfirm, Space, Table, Tag, Typography, message } from 'antd';
import { DatabaseOutlined, PlusOutlined, ApiOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function DatasourcesPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [testing, setTesting] = useState<number | null>(null);
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/datasources').then(setRows);
  }, []);

  useEffect(load, [load]);

  const test = async (r: any) => {
    setTesting(r.id);
    try {
      await api(`/api/datasources/${r.id}/test`, { method: 'POST' });
      message.success(`「${r.name}」连接成功`);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setTesting(null);
    }
  };

  const save = async () => {
    try {
      const values = await form.validateFields();
      if (editing) {
        await api(`/api/datasources/${editing.id}`, { method: 'PUT', body: JSON.stringify(values) });
        message.success('数据源已更新');
      } else {
        await api('/api/datasources', { method: 'POST', body: JSON.stringify(values) });
        message.success('数据源已注册');
      }
      setOpen(false);
      setEditing(null);
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    try {
      await api(`/api/datasources/${r.id}`, { method: 'DELETE' });
      message.success('已删除');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <div>
          <Typography.Title level={5} style={{ margin: 0 }}>
            数据源管理
          </Typography.Title>
          <Typography.Text type="secondary">
            平台数据来源为远程 PostgreSQL（硬性约束 C1.1），密码加密存储；内置演示数仓用于开箱体验
          </Typography.Text>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(null);
            form.resetFields();
            form.setFieldsValue({ port: 5432 });
            setOpen(true);
          }}
        >
          注册 PostgreSQL 数据源
        </Button>
      </div>
      <Table
        rowKey="id"
        dataSource={rows}
        pagination={false}
        style={{ marginTop: 12 }}
        columns={[
          {
            title: '数据源',
            dataIndex: 'name',
            render: (v, r) => (
              <span>
                <DatabaseOutlined style={{ marginRight: 8, color: '#1677ff' }} />
                {v} <Typography.Text type="secondary">（{r.code}）</Typography.Text>
              </span>
            ),
          },
          { title: '类型', dataIndex: 'type', width: 110, render: (v) => (v === 'postgres' ? <Tag color="blue">PostgreSQL</Tag> : <Tag>内置演示</Tag>) },
          { title: '连接', width: 220, render: (_, r) => (r.type === 'postgres' ? `${r.host}:${r.port}/${r.database}` : '本地 SQLite') },
          { title: '来源表数', dataIndex: 'model_count', width: 90 },
          { title: '状态', dataIndex: 'enabled', width: 90, render: (v) => (v ? <Badge status="success" text="启用" /> : <Badge status="default" text="停用" />) },
          { title: '说明', dataIndex: 'description', ellipsis: true },
          {
            title: '操作',
            width: 200,
            render: (_, r) => (
              <Space size="small">
                <Button size="small" icon={<ApiOutlined />} loading={testing === r.id} onClick={() => test(r)}>
                  测试连接
                </Button>
                {r.type === 'postgres' && (
                  <>
                    <a
                      onClick={() => {
                        setEditing(r);
                        form.setFieldsValue({ ...r, password: undefined });
                        setOpen(true);
                      }}
                    >
                      编辑
                    </a>
                    <Popconfirm title="确认删除该数据源？" onConfirm={() => del(r)}>
                      <a style={{ color: '#ff4d4f' }}>删除</a>
                    </Popconfirm>
                  </>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal title={editing ? '编辑数据源' : '注册 PostgreSQL 数据源'} open={open} onOk={save} onCancel={() => setOpen(false)} okText="保存" destroyOnClose>
        <Form form={form} labelCol={{ span: 6 }}>
          {!editing && (
            <Form.Item label="编码" name="code" rules={[{ required: true }, { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母数字下划线' }]}>
              <Input placeholder="如 ds_prod" />
            </Form.Item>
          )}
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="主机地址" name="host" rules={[{ required: true }]}>
            <Input placeholder="如 192.168.1.10" />
          </Form.Item>
          <Form.Item label="端口" name="port" rules={[{ required: true }]}>
            <InputNumber min={1} max={65535} style={{ width: 140 }} />
          </Form.Item>
          <Form.Item label="用户名" name="username" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="密码" name="password" rules={editing ? [] : [{ required: true }]}>
            <Input.Password placeholder={editing ? '不修改请留空' : ''} />
          </Form.Item>
          <Form.Item label="数据库名" name="database" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="说明" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
