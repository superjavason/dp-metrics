'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Button, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Switch, Table, Tag, Tabs, Typography, message,
} from 'antd';
import { PlusOutlined, PlayCircleOutlined, EyeOutlined, CloudUploadOutlined, SyncOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function DatasetsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [dims, setDims] = useState<any[]>([]);
  const [taskRuns, setTaskRuns] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [dataView, setDataView] = useState<any>(null);
  const [busy, setBusy] = useState<string>('');
  const [form] = Form.useForm();

  const load = useCallback(() => {
    api<any[]>('/api/datasets').then(setRows);
    api<{ tasks: any[]; runs: any[] }>('/api/tasks').then((r) => setTaskRuns(r.runs));
  }, []);

  useEffect(() => {
    load();
    api<any[]>('/api/metrics?market=1').then(setMetrics);
    api<any[]>('/api/dimensions').then(setDims);
  }, [load]);

  const save = async () => {
    try {
      const values = await form.validateFields();
      const payload = {
        ...values,
        metrics: (values.metric_codes || []).map((code: string) => ({ code, alias: metrics.find((m) => m.code === code)?.name || code })),
        dimensions: (values.dimension_codes || []).map((code: string) => ({ code, alias: dims.find((d) => d.code === code)?.name || code })),
      };
      if (editing) {
        await api(`/api/datasets/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        message.success('数据集已更新');
      } else {
        await api('/api/datasets', { method: 'POST', body: JSON.stringify(payload) });
        message.success('数据集已创建，可预览后发布');
      }
      setOpen(false);
      setEditing(null);
      load();
    } catch (e) {
      if ((e as any).errorFields) return;
      message.error((e as Error).message);
    }
  };

  const doPreview = async (r: any) => {
    setBusy(`preview${r.id}`);
    try {
      setPreview({ name: r.name, result: await api(`/api/datasets/${r.id}/preview`, { method: 'POST' }) });
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const publish = async (r: any) => {
    setBusy(`publish${r.id}`);
    try {
      const res = await api<{ rows: number; table: string }>(`/api/datasets/${r.id}/publish`, { method: 'POST' });
      message.success(`发布成功：${res.rows} 行写入结果表 ${res.table}，调度任务已自动创建`);
      load();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const refresh = async (r: any) => {
    setBusy(`refresh${r.id}`);
    try {
      const res = await api<{ rows: number }>(`/api/datasets/${r.id}/refresh`, { method: 'POST' });
      message.success(`已全量更新：${res.rows} 行`);
      load();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const viewData = async (r: any) => {
    try {
      setDataView({ name: r.name, ...(await api(`/api/datasets/${r.id}/data`)) });
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const toggleTask = async (task: any, paused: boolean) => {
    await api(`/api/tasks/${task.id}`, { method: 'PUT', body: JSON.stringify({ paused }) });
    message.success(paused ? '调度已暂停' : '调度已恢复');
    load();
  };

  const del = async (r: any) => {
    await api(`/api/datasets/${r.id}`, { method: 'DELETE' });
    message.success('数据集已删除，调度任务已停止');
    load();
  };

  const openForm = (r: any | null) => {
    setEditing(r);
    form.resetFields();
    if (r) {
      form.setFieldsValue({
        ...r,
        metric_codes: r.metrics.map((m: any) => m.code),
        dimension_codes: r.dimensions.map((d: any) => d.code),
      });
    } else {
      form.setFieldsValue({ grain: 'month', range_days: 365, schedule_cycle: 'day', schedule_time: '08:00' });
    }
    setOpen(true);
  };

  const cycleLabel: Record<string, string> = { day: '每日', week: '每周', month: '每月' };

  return (
    <div>
      <div className="page-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <Typography.Title level={5} style={{ margin: 0 }}>
              主题数据集
            </Typography.Title>
            <Typography.Text type="secondary">
              按主题组合指标与维度 → 自动生成查询逻辑 → 发布为结果表并自动创建调度任务（全量覆盖更新）
            </Typography.Text>
          </div>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
            新建数据集
          </Button>
        </div>
        <Table
          rowKey="id"
          size="middle"
          dataSource={rows}
          pagination={false}
          columns={[
            {
              title: '数据集',
              width: 240,
              render: (_, r) => (
                <span>
                  {r.name} <Typography.Text type="secondary">（{r.code}）</Typography.Text>
                </span>
              ),
            },
            { title: '主题', dataIndex: 'theme', width: 110, render: (v) => <Tag color="geekblue">{v}</Tag> },
            { title: '指标', width: 220, render: (_, r) => r.metrics.map((m: any) => m.alias).join('、') },
            { title: '维度', width: 160, render: (_, r) => r.dimensions.map((d: any) => d.alias).join('、') || '-' },
            {
              title: '调度',
              width: 170,
              render: (_, r) =>
                r.task ? (
                  <Space size={4}>
                    <Tag color={r.task.paused ? 'default' : 'green'}>
                      {cycleLabel[r.task.cycle]} {r.task.time}
                    </Tag>
                    <Switch size="small" checked={!r.task.paused} onChange={(c) => toggleTask(r.task, !c)} />
                  </Space>
                ) : (
                  <Tag>未发布</Tag>
                ),
            },
            {
              title: '状态',
              width: 100,
              render: (_, r) =>
                r.published ? <Tag color="success">已发布</Tag> : <Tag>草稿</Tag>,
            },
            { title: '最近更新', dataIndex: 'last_run_at', width: 160, render: (v) => (v ? v.slice(0, 19).replace('T', ' ') : '-') },
            {
              title: '操作',
              width: 300,
              render: (_, r) => (
                <Space size="small" wrap>
                  <Button size="small" icon={<EyeOutlined />} loading={busy === `preview${r.id}`} onClick={() => doPreview(r)}>
                    预览
                  </Button>
                  {!r.published ? (
                    <Button size="small" type="primary" icon={<CloudUploadOutlined />} loading={busy === `publish${r.id}`} onClick={() => publish(r)}>
                      发布
                    </Button>
                  ) : (
                    <>
                      <Button size="small" icon={<SyncOutlined />} loading={busy === `refresh${r.id}`} onClick={() => refresh(r)}>
                        更新
                      </Button>
                      <Button size="small" icon={<PlayCircleOutlined />} onClick={() => viewData(r)}>
                        数据
                      </Button>
                    </>
                  )}
                  <a onClick={() => openForm(r)}>编辑</a>
                  <Popconfirm title="删除数据集将同时停止调度任务，确认？" onConfirm={() => del(r)}>
                    <a style={{ color: '#ff4d4f' }}>删除</a>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </div>

      <div className="page-card">
        <Typography.Title level={5}>调度运行日志</Typography.Title>
        <Table
          rowKey="id"
          size="small"
          dataSource={taskRuns}
          pagination={{ pageSize: 8 }}
          columns={[
            { title: '类型', dataIndex: 'task_type', width: 90, render: (v) => (v === 'dataset' ? <Tag color="blue">数据集</Tag> : <Tag color="purple">推送</Tag>) },
            { title: '状态', dataIndex: 'status', width: 90, render: (v) => (v === 'success' ? <Tag color="success">成功</Tag> : v === 'failed' ? <Tag color="error">失败</Tag> : <Tag color="processing">运行中</Tag>) },
            { title: '信息', dataIndex: 'message', ellipsis: true },
            { title: '开始时间', dataIndex: 'started_at', width: 170, render: (v) => v?.slice(0, 19).replace('T', ' ') },
          ]}
        />
      </div>

      <Modal title={editing ? `编辑数据集：${editing.name}` : '新建主题数据集'} open={open} onOk={save} onCancel={() => setOpen(false)} okText="保存" width={640} destroyOnClose>
        <Form form={form} labelCol={{ span: 5 }}>
          {!editing && (
            <Form.Item label="编码" name="code" rules={[{ required: true }, { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母数字下划线' }]}>
              <Input placeholder="如 ds_sales" />
            </Form.Item>
          )}
          <Form.Item label="名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="如 销售分析主题数据集" />
          </Form.Item>
          <Form.Item label="所属主题" name="theme" rules={[{ required: true }]}>
            <Select
              options={['销售分析', '经营分析', '渠道分析', '供应链分析', '财务分析'].map((t) => ({ label: t, value: t }))}
              showSearch
            />
          </Form.Item>
          <Form.Item label="指标" name="metric_codes" rules={[{ required: true, message: '请选择指标' }]}>
            <Select mode="multiple" optionFilterProp="label" options={metrics.map((m) => ({ label: `${m.name}（${m.code}）`, value: m.code }))} />
          </Form.Item>
          <Form.Item label="维度" name="dimension_codes">
            <Select mode="multiple" options={dims.map((d) => ({ label: d.name, value: d.code }))} />
          </Form.Item>
          <Form.Item label="时间粒度" name="grain">
            <Radio.Group
              options={[
                { label: '日', value: 'day' },
                { label: '月', value: 'month' },
                { label: '年', value: 'year' },
              ]}
              optionType="button"
            />
          </Form.Item>
          <Form.Item label="数据范围" name="range_days" tooltip="结果表包含最近 N 天数据">
            <InputNumber min={7} max={1100} addonAfter="天" />
          </Form.Item>
          <Form.Item label="调度周期" name="schedule_cycle">
            <Radio.Group
              options={[
                { label: '每日', value: 'day' },
                { label: '每周', value: 'week' },
                { label: '每月', value: 'month' },
              ]}
              optionType="button"
            />
          </Form.Item>
          <Form.Item label="执行时间" name="schedule_time" rules={[{ pattern: /^\d{2}:\d{2}$/, message: '格式 HH:mm' }]}>
            <Input style={{ width: 120 }} placeholder="08:00" />
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {() =>
              form.getFieldValue('schedule_cycle') !== 'day' && (
                <Form.Item label="执行日" name="schedule_day" tooltip="周调度填周几(1-7)，月调度填几号(1-28)">
                  <InputNumber min={1} max={28} />
                </Form.Item>
              )
            }
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer title={`数据集预览：${preview?.name || ''}`} open={!!preview} onClose={() => setPreview(null)} width={860}>
        {preview && (
          <Tabs
            items={[
              {
                key: 'data',
                label: '计算结果（前100行）',
                children: (
                  <Table
                    rowKey={(_, i) => String(i)}
                    size="small"
                    dataSource={preview.result.rows}
                    scroll={{ x: 'max-content' }}
                    columns={preview.result.columns.map((c: any) => ({
                      title: c.title,
                      dataIndex: c.key,
                      render: (v: any) => (typeof v === 'number' ? v.toLocaleString('zh-CN') : (v ?? '-')),
                    }))}
                    pagination={{ pageSize: 15 }}
                  />
                ),
              },
              {
                key: 'sql',
                label: '查询逻辑',
                children: (
                  <pre style={{ background: '#f6f8fa', padding: 12, borderRadius: 8, whiteSpace: 'pre-wrap' }}>
                    {(preview.result.sql || []).join('\n\n')}
                  </pre>
                ),
              },
            ]}
          />
        )}
      </Drawer>

      <Drawer title={`结果表数据：${dataView?.name || ''}`} open={!!dataView} onClose={() => setDataView(null)} width={860}>
        {dataView && (
          <Table
            rowKey={(_, i) => String(i)}
            size="small"
            dataSource={dataView.rows}
            scroll={{ x: 'max-content' }}
            columns={dataView.columns.map((c: string) => ({
              title: c,
              dataIndex: c,
              render: (v: any) => (typeof v === 'number' ? v.toLocaleString('zh-CN') : (v ?? '-')),
            }))}
            pagination={{ pageSize: 15 }}
          />
        )}
      </Drawer>
    </div>
  );
}
