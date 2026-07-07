'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Table, Tag, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';
import { WINDOW_TYPE_LABELS } from '@/lib/types';

export default function WindowsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [wtype, setWtype] = useState('ROLLING_N_MONTHS');
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/windows').then(setRows);
  }, []);

  useEffect(load, [load]);

  const create = async () => {
    try {
      const values = await form.validateFields();
      await api('/api/windows', { method: 'POST', body: JSON.stringify(values) });
      message.success('时间窗口已创建');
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
      await api(`/api/windows/${r.id}`, { method: 'DELETE' });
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
            时间窗口定义
          </Typography.Title>
          <Typography.Text type="secondary">
            供派生/衍生指标与实例生成引用。流量型指标按窗口累加，存量型取快照值（滚动窗口取月末均值）
          </Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          自定义时间窗口
        </Button>
      </div>
      <Table
        rowKey="id"
        size="middle"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '编码', dataIndex: 'code', width: 140, render: (v) => <Typography.Text code>{v}</Typography.Text> },
          { title: '名称', dataIndex: 'name', width: 130 },
          {
            title: '类型',
            dataIndex: 'wtype',
            width: 130,
            render: (v, r) => (
              <Tag color="blue">
                {WINDOW_TYPE_LABELS[v as keyof typeof WINDOW_TYPE_LABELS]}
                {r.n ? ` N=${r.n}` : ''}
              </Tag>
            ),
          },
          { title: '当前区间（以昨日为基准）', dataIndex: 'preview', width: 220, render: (v) => v || '-' },
          { title: '来源', dataIndex: 'builtin', width: 90, render: (v) => (v ? <Tag color="gold">系统内置</Tag> : <Tag>自定义</Tag>) },
          { title: '说明', dataIndex: 'description', ellipsis: true },
          {
            title: '操作',
            width: 90,
            render: (_, r) =>
              r.builtin ? (
                <Typography.Text type="secondary">不可删改</Typography.Text>
              ) : (
                <Popconfirm title="确认删除？" onConfirm={() => del(r)}>
                  <a style={{ color: '#ff4d4f' }}>删除</a>
                </Popconfirm>
              ),
          },
        ]}
      />
      <Modal title="自定义时间窗口" open={open} onOk={create} onCancel={() => setOpen(false)} okText="保存" destroyOnClose>
        <Form form={form} labelCol={{ span: 6 }} initialValues={{ wtype: 'ROLLING_N_MONTHS' }}>
          <Form.Item label="编码" name="code" rules={[{ required: true }, { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母数字下划线' }]}>
            <Input placeholder="如 ROLLING_6M" />
          </Form.Item>
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="如 滚动6个月" />
          </Form.Item>
          <Form.Item label="窗口类型" name="wtype" rules={[{ required: true }]}>
            <Select
              onChange={setWtype}
              options={[
                { label: '月累计 MTD', value: 'MTD' },
                { label: '季累计 QTD', value: 'QTD' },
                { label: '年累计 YTD', value: 'YTD' },
                { label: '近N天', value: 'LAST_N_DAYS' },
                { label: '滚动N个月', value: 'ROLLING_N_MONTHS' },
                { label: '自定义起始规则', value: 'CUSTOM' },
              ]}
            />
          </Form.Item>
          {(wtype === 'ROLLING_N_MONTHS' || wtype === 'LAST_N_DAYS') && (
            <Form.Item label={wtype === 'LAST_N_DAYS' ? '天数 N' : '月数 N'} name="n" rules={[{ required: true, message: '请填写 N' }]}>
              <InputNumber min={1} max={120} />
            </Form.Item>
          )}
          {wtype === 'CUSTOM' && (
            <Form.Item
              label="起始规则"
              name="custom_rule"
              rules={[{ required: true, message: '请填写规则' }]}
              tooltip="支持：-6M（前推6个月）/ -90D（前推90天）/ M_START / Q_START / Y_START"
            >
              <Input placeholder="如 -6M" />
            </Form.Item>
          )}
          <Form.Item label="说明" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
