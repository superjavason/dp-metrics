'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input, Modal, Popconfirm, Select, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function QualifiersPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/qualifiers').then(setRows);
    api<any[]>('/api/models').then(setModels);
  }, []);

  useEffect(load, [load]);

  const dimensionFields = (models[0]?.fields || []).filter((f: any) => f.ftype === 'dimension');

  const create = async () => {
    try {
      const values = await form.validateFields();
      await api('/api/qualifiers', { method: 'POST', body: JSON.stringify(values) });
      message.success('业务限定已创建');
      setOpen(false);
      form.resetFields();
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const del = async (r: any) => {
    try {
      await api(`/api/qualifiers/${r.id}`, { method: 'DELETE' });
      message.success('已删除');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <Typography.Title level={5} style={{ margin: 0 }}>
            业务限定（修饰词）
          </Typography.Title>
          <Typography.Text type="secondary">可复用的过滤条件，供派生指标引用，如"现代商超渠道"、"能量饮料品类"</Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          新建限定
        </Button>
      </div>
      <Table
        rowKey="id"
        size="middle"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '编码', dataIndex: 'code', width: 120 },
          { title: '名称', dataIndex: 'name', width: 160 },
          {
            title: '限定条件',
            render: (_, r) => (
              <Tag color="geekblue">
                {r.field} {r.operator} {r.value}
              </Tag>
            ),
          },
          { title: '说明', dataIndex: 'description' },
          {
            title: '操作',
            width: 80,
            render: (_, r) => (
              <Popconfirm title="确认删除？" onConfirm={() => del(r)}>
                <a style={{ color: '#ff4d4f' }}>删除</a>
              </Popconfirm>
            ),
          },
        ]}
      />
      <Modal title="新建业务限定" open={open} onOk={create} onCancel={() => setOpen(false)} okText="保存">
        <Form form={form} labelCol={{ span: 5 }} initialValues={{ operator: '=' }}>
          <Form.Item
            label="编码"
            name="code"
            rules={[
              { required: true, message: '请输入编码' },
              { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母、数字、下划线' },
            ]}
          >
            <Input placeholder="如 q_north" />
          </Form.Item>
          <Form.Item label="名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
            <Input placeholder="如 华北大区" />
          </Form.Item>
          <Form.Item label="限定字段" name="field" rules={[{ required: true, message: '请选择字段' }]}>
            <Select options={dimensionFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))} />
          </Form.Item>
          <Form.Item label="操作符" name="operator" rules={[{ required: true }]}>
            <Select
              options={[
                { label: '= 等于', value: '=' },
                { label: '!= 不等于', value: '!=' },
                { label: 'in 包含（逗号分隔多值）', value: 'in' },
              ]}
            />
          </Form.Item>
          <Form.Item label="限定值" name="value" rules={[{ required: true, message: '请输入值' }]}>
            <Input placeholder="如 华北；in 操作时用逗号分隔：华北,东北" />
          </Form.Item>
          <Form.Item label="说明" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
