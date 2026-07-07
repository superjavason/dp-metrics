'use client';

import { useEffect, useMemo, useState } from 'react';
import { Form, Input, InputNumber, Modal, Radio, Select, message } from 'antd';
import { api } from '@/lib/client';
import { PERIOD_LABELS } from '@/lib/types';

interface Props {
  open: boolean;
  editing: any | null; // null = 新建
  onClose: (refreshed: boolean) => void;
}

// 指标新建/编辑表单（原子/派生/复合三种类型）
export default function MetricFormModal({ open, editing, onClose }: Props) {
  const [form] = Form.useForm();
  const [type, setType] = useState<'atomic' | 'derived' | 'composite'>('atomic');
  const [models, setModels] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [qualifiers, setQualifiers] = useState<any[]>([]);
  const [catalogs, setCatalogs] = useState<any[]>([]);
  const [dims, setDims] = useState<any[]>([]);
  const [agg, setAgg] = useState('SUM');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<any[]>('/api/models').then(setModels);
    api<any[]>('/api/metrics').then(setMetrics);
    api<any[]>('/api/qualifiers').then(setQualifiers);
    api<any[]>('/api/catalogs').then(setCatalogs);
    api<any[]>('/api/dimensions').then(setDims);
    if (editing) {
      setType(editing.type);
      setAgg(editing.agg || 'SUM');
      form.setFieldsValue({ ...editing });
    } else {
      form.resetFields();
      setType('atomic');
      setAgg('SUM');
      form.setFieldsValue({ type: 'atomic', agg: 'SUM', time_period: 'natural', visibility: 'public', decimals: 0, model_id: 1 });
    }
  }, [open, editing, form]);

  const measureFields = useMemo(() => {
    const modelId = form.getFieldValue('model_id') || 1;
    const model = models.find((m) => m.id === modelId);
    return (model?.fields || []).filter((f: any) => f.ftype === 'measure');
  }, [models, form, open]);

  const atomicMetrics = metrics.filter((m) => m.type === 'atomic');

  const save = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      if (editing) {
        await api(`/api/metrics/${editing.id}`, { method: 'PUT', body: JSON.stringify(values) });
        message.success('指标已更新');
      } else {
        await api('/api/metrics', { method: 'POST', body: JSON.stringify(values) });
        message.success('指标已创建（草稿状态，提交发布后进入审批）');
      }
      onClose(true);
    } catch (e) {
      if ((e as any).errorFields) return; // 表单校验错误
      message.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editing ? `编辑指标：${editing.name}` : '新建指标'}
      open={open}
      onOk={save}
      onCancel={() => onClose(false)}
      confirmLoading={saving}
      width={680}
      okText="保存"
      destroyOnClose
    >
      <Form form={form} labelCol={{ span: 5 }} wrapperCol={{ span: 18 }}>
        <Form.Item label="指标类型" name="type" rules={[{ required: true }]}>
          <Radio.Group
            disabled={!!editing}
            onChange={(e) => setType(e.target.value)}
            options={[
              { label: '原子指标', value: 'atomic' },
              { label: '派生指标', value: 'derived' },
              { label: '复合指标', value: 'composite' },
            ]}
            optionType="button"
            buttonStyle="solid"
          />
        </Form.Item>
        <Form.Item
          label="指标编码"
          name="code"
          rules={[
            { required: true, message: '请输入编码' },
            { pattern: /^[a-zA-Z_][a-zA-Z0-9_]*$/, message: '仅限字母、数字、下划线' },
          ]}
        >
          <Input disabled={!!editing} placeholder="如 xse_south（唯一，创建后不可修改）" />
        </Form.Item>
        <Form.Item label="指标名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
          <Input placeholder="如 华南销售额" />
        </Form.Item>
        <Form.Item label="指标别名" name="alias" tooltip="逗号分隔，供智能问答匹配">
          <Input placeholder="如 华南营收,华南GMV" />
        </Form.Item>
        <Form.Item label="所属目录" name="catalog_id">
          <Select
            allowClear
            options={catalogs.map((c) => ({
              label: c.parent_id ? `　${c.name}` : c.name,
              value: c.id,
            }))}
          />
        </Form.Item>

        {type === 'atomic' && (
          <>
            <Form.Item label="数据模型" name="model_id" rules={[{ required: true, message: '请选择模型' }]}>
              <Select options={models.map((m) => ({ label: m.name, value: m.id }))} />
            </Form.Item>
            <Form.Item label="聚合方式" name="agg" rules={[{ required: true }]}>
              <Select
                onChange={setAgg}
                options={[
                  { label: 'SUM 求和', value: 'SUM' },
                  { label: 'COUNT 计数', value: 'COUNT' },
                  { label: 'AVG 平均', value: 'AVG' },
                  { label: 'MAX 最大', value: 'MAX' },
                  { label: 'MIN 最小', value: 'MIN' },
                  { label: 'COUNT_DISTINCT 去重计数', value: 'COUNT_DISTINCT' },
                  { label: '自定义聚合表达式', value: 'EXPR' },
                ]}
              />
            </Form.Item>
            {agg === 'EXPR' ? (
              <Form.Item label="聚合表达式" name="measure_expr" rules={[{ required: true, message: '请输入表达式' }]}>
                <Input placeholder="如 SUM(amount) - SUM(cost)" />
              </Form.Item>
            ) : (
              <Form.Item label="度量字段" name="measure_expr" rules={[{ required: true, message: '请选择字段' }]}>
                <Select
                  options={[
                    ...measureFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name })),
                    ...(agg === 'COUNT' || agg === 'COUNT_DISTINCT'
                      ? [
                          { label: '记录行(id)', value: 'id' },
                          { label: '经销商(dealer_id)', value: 'dealer_id' },
                          { label: '终端网点(terminal_id)', value: 'terminal_id' },
                        ]
                      : []),
                  ]}
                />
              </Form.Item>
            )}
          </>
        )}

        {type === 'derived' && (
          <>
            <Form.Item label="基础原子指标" name="parent_metric_id" rules={[{ required: true, message: '请选择原子指标' }]}>
              <Select
                showSearch
                optionFilterProp="label"
                options={atomicMetrics.map((m) => ({ label: `${m.name}（${m.code}）`, value: m.id }))}
              />
            </Form.Item>
            <Form.Item label="统计周期" name="time_period" rules={[{ required: true }]}>
              <Select options={Object.entries(PERIOD_LABELS).map(([v, l]) => ({ label: l, value: v }))} />
            </Form.Item>
            <Form.Item label="业务限定" name="qualifier_ids">
              <Select
                mode="multiple"
                allowClear
                placeholder="可多选，条件叠加"
                options={qualifiers.map((q) => ({ label: `${q.name}（${q.field} ${q.operator} ${q.value}）`, value: q.id }))}
              />
            </Form.Item>
          </>
        )}

        {type === 'composite' && (
          <Form.Item
            label="计算公式"
            name="formula"
            rules={[{ required: true, message: '请输入公式' }]}
            tooltip="引用其他指标编码，支持 + - * / ( ) 与数字"
          >
            <Input placeholder="如 ml / xse * 100" />
          </Form.Item>
        )}

        <Form.Item label="单位" name="unit">
          <Input placeholder="如 元 / 箱 / %" style={{ width: 160 }} />
        </Form.Item>
        <Form.Item label="小数位" name="decimals">
          <InputNumber min={0} max={4} />
        </Form.Item>
        <Form.Item label="可见性" name="visibility">
          <Radio.Group
            options={[
              { label: '公开', value: 'public' },
              { label: '受限（需申请）', value: 'restricted' },
            ]}
          />
        </Form.Item>
        <Form.Item label="可用维度" name="dimension_codes">
          <Select mode="multiple" allowClear options={dims.map((d) => ({ label: d.name, value: d.code }))} />
        </Form.Item>
        <Form.Item label="业务口径说明" name="description">
          <Input.TextArea rows={3} placeholder="指标的业务定义、统计口径、数据来源等" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
