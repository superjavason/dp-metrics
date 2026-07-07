'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input, Modal, Select, Table, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function DimensionsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/dimensions').then(setRows);
    api<any[]>('/api/models').then(setModels);
  }, []);

  useEffect(load, [load]);

  const dimensionFields = (models[0]?.fields || []).filter((f: any) => f.ftype === 'dimension');

  const create = async () => {
    try {
      const values = await form.validateFields();
      await api('/api/dimensions', { method: 'POST', body: JSON.stringify(values) });
      message.success('维度已创建');
      setOpen(false);
      form.resetFields();
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Typography.Title level={5} style={{ margin: 0 }}>
          维度管理
        </Typography.Title>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          新建维度
        </Button>
      </div>
      <Table
        rowKey="id"
        size="middle"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '维度编码', dataIndex: 'code', width: 140 },
          { title: '维度名称', dataIndex: 'name', width: 140 },
          { title: '绑定字段', dataIndex: 'field', width: 140, render: (v) => <Typography.Text code>{v}</Typography.Text> },
          { title: '说明', dataIndex: 'description' },
        ]}
      />
      <Modal title="新建维度" open={open} onOk={create} onCancel={() => setOpen(false)} okText="保存">
        <Form form={form} labelCol={{ span: 5 }}>
          <Form.Item
            label="维度编码"
            name="code"
            rules={[
              { required: true, message: '请输入编码' },
              { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母、数字、下划线' },
            ]}
          >
            <Input placeholder="如 city" />
          </Form.Item>
          <Form.Item label="维度名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
            <Input placeholder="如 城市" />
          </Form.Item>
          <Form.Item label="绑定字段" name="field" rules={[{ required: true, message: '请选择字段' }]}>
            <Select options={dimensionFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))} />
          </Form.Item>
          <Form.Item label="说明" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
