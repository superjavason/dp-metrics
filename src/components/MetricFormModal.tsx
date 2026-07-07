'use client';

import { useEffect, useMemo, useState } from 'react';
import { Form, Input, InputNumber, Modal, Radio, Select, Typography, message } from 'antd';
import { api } from '@/lib/client';
import { SEMANTIC_LABELS } from '@/lib/types';
import FilterTreeEditor, { type FieldOption } from './FilterTreeEditor';

interface Props {
  open: boolean;
  editing: any | null;
  onClose: (refreshed: boolean) => void;
}

// 指标新建/编辑表单（原子/派生/衍生三种类型 + 语义类型 + 时间窗口 + 过滤条件树）
export default function MetricFormModal({ open, editing, onClose }: Props) {
  const [form] = Form.useForm();
  const [type, setType] = useState<'atomic' | 'derived' | 'composite'>('atomic');
  const [models, setModels] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [windows, setWindows] = useState<any[]>([]);
  const [catalogs, setCatalogs] = useState<any[]>([]);
  const [dims, setDims] = useState<any[]>([]);
  const [agg, setAgg] = useState('SUM');
  const [modelId, setModelId] = useState<number>(1);
  const [parentId, setParentId] = useState<number | undefined>();
  const [filterTree, setFilterTree] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<any[]>('/api/models').then(setModels);
    api<any[]>('/api/metrics').then(setMetrics);
    api<any[]>('/api/windows').then((ws) => setWindows(ws.filter((w) => w.enabled)));
    api<any[]>('/api/catalogs').then(setCatalogs);
    api<any[]>('/api/dimensions').then(setDims);
    if (editing) {
      setType(editing.type);
      setAgg(editing.agg || 'SUM');
      setModelId(editing.model_id || 1);
      setParentId(editing.parent_metric_id || undefined);
      setFilterTree(editing.filter_tree || null);
      form.setFieldsValue({ ...editing });
    } else {
      form.resetFields();
      setType('atomic');
      setAgg('SUM');
      setFilterTree(null);
      form.setFieldsValue({ type: 'atomic', agg: 'SUM', semantic_type: 'flow', visibility: 'public', decimals: 2, model_id: 1 });
      setModelId(1);
    }
  }, [open, editing, form]);

  const currentModel = models.find((m) => m.id === modelId);
  const measureFields = (currentModel?.fields || []).filter((f: any) => f.aggregatable);

  // 派生指标过滤字段选项：基础指标所属来源表的非度量字段 + 维度表维度
  const filterFieldOptions: FieldOption[] = useMemo(() => {
    const parent = metrics.find((m) => m.id === parentId);
    let baseModelId = parent?.model_id;
    // 链式派生：向上找原子指标的模型
    let p = parent;
    while (p && p.type === 'derived') {
      p = metrics.find((m) => m.id === p.parent_metric_id);
      baseModelId = p?.model_id ?? baseModelId;
    }
    const model = models.find((m) => m.id === baseModelId) || models[0];
    const opts: FieldOption[] = (model?.fields || [])
      .filter((f: any) => !f.aggregatable)
      .map((f: any) => ({ label: `${f.label}(${f.name})`, field: f.name }));
    for (const d of dims) {
      if (d.dim_model_id) opts.push({ label: `${d.name}(${d.field})`, field: d.field, dimension_id: d.id });
    }
    return opts;
  }, [metrics, models, dims, parentId]);

  const baseMetricOptions = metrics.filter((m) => m.type === 'atomic' || m.type === 'derived');

  const save = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const payload = { ...values, filter_tree: type === 'derived' ? filterTree : undefined };
      if (editing) {
        await api(`/api/metrics/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        message.success('指标已更新');
      } else {
        await api('/api/metrics', { method: 'POST', body: JSON.stringify(payload) });
        message.success('指标已创建（草稿状态，提交发布后进入审批）');
      }
      onClose(true);
    } catch (e) {
      if ((e as any).errorFields) return;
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
      width={760}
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
              { label: '衍生指标', value: 'composite' },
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
          <Input disabled={!!editing} placeholder="唯一标识，创建后不可修改" />
        </Form.Item>
        <Form.Item label="指标名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
          <Input />
        </Form.Item>
        <Form.Item label="指标别名" name="alias" tooltip="逗号分隔，供智能问答匹配">
          <Input />
        </Form.Item>
        <Form.Item label="所属目录" name="catalog_id">
          <Select allowClear options={catalogs.map((c) => ({ label: c.parent_id ? `　${c.name}` : c.name, value: c.id }))} />
        </Form.Item>

        {type === 'atomic' && (
          <>
            <Form.Item label="来源表" name="model_id" rules={[{ required: true, message: '请选择来源表' }]}>
              <Select
                onChange={(v) => setModelId(v)}
                options={models.filter((m) => m.time_field).map((m) => ({ label: `${m.name}（${m.table_name}）`, value: m.id }))}
              />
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
              <Form.Item label="取值字段" name="measure_expr" rules={[{ required: true, message: '请选择字段' }]}>
                <Select
                  options={[
                    ...measureFields.map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name })),
                    ...(agg === 'COUNT' || agg === 'COUNT_DISTINCT'
                      ? (currentModel?.fields || [])
                          .filter((f: any) => !f.aggregatable)
                          .map((f: any) => ({ label: `${f.label}（${f.name}）`, value: f.name }))
                          .concat([{ label: '记录行(id)', value: 'id' }])
                      : []),
                  ]}
                />
              </Form.Item>
            )}
            <Form.Item
              label="语义类型"
              name="semantic_type"
              rules={[{ required: true }]}
              tooltip="流量型可按时间累加（如销售额）；存量型取时点快照（如库存量）"
            >
              <Radio.Group options={Object.entries(SEMANTIC_LABELS).map(([v, l]) => ({ label: l, value: v }))} />
            </Form.Item>
          </>
        )}

        {type === 'derived' && (
          <>
            <Form.Item label="基础指标" name="parent_metric_id" rules={[{ required: true, message: '请选择基础指标' }]} tooltip="支持基于原子指标或已有派生指标链式定义">
              <Select
                showSearch
                optionFilterProp="label"
                onChange={(v) => setParentId(v)}
                options={baseMetricOptions.map((m) => ({
                  label: `${m.name}（${m.code}）${m.type === 'derived' ? ' [派生]' : ''}`,
                  value: m.id,
                }))}
              />
            </Form.Item>
            <Form.Item label="时间窗口" name="time_window_id" rules={[{ required: true, message: '请选择时间窗口' }]}>
              <Select
                options={windows.map((w) => ({ label: `${w.name}${w.preview ? `（${w.preview}）` : ''}`, value: w.id }))}
              />
            </Form.Item>
            <Form.Item label="过滤条件" tooltip="支持 AND/OR 嵌套逻辑树；维度表字段将自动 JOIN 关联">
              <FilterTreeEditor value={filterTree} onChange={setFilterTree} fieldOptions={filterFieldOptions} />
            </Form.Item>
            <Form.Item label="语义类型">
              <Typography.Text type="secondary">自动继承基础指标的语义类型，不可手动修改</Typography.Text>
            </Form.Item>
          </>
        )}

        {type === 'composite' && (
          <>
            <Form.Item
              label="计算公式"
              name="formula"
              rules={[{ required: true, message: '请输入公式' }]}
              tooltip="引用其他指标编码（含衍生指标，自动递归展开），支持 + - * / ( )；除法分母为0时结果返回0"
            >
              <Input placeholder="如 ml / xse * 100" />
            </Form.Item>
            <Form.Item label="时间窗口" name="time_window_id" tooltip="选择后所有子指标统一使用该窗口；不选则跟随查询范围">
              <Select allowClear options={windows.map((w) => ({ label: w.name, value: w.id }))} />
            </Form.Item>
            <Form.Item label="语义类型" name="semantic_type" tooltip="自动推断：引用指标含存量型则为存量型；可手动覆盖">
              <Radio.Group options={Object.entries(SEMANTIC_LABELS).map(([v, l]) => ({ label: l, value: v }))} />
            </Form.Item>
          </>
        )}

        <Form.Item label="单位" name="unit">
          <Input style={{ width: 160 }} placeholder="如 元 / 箱 / %" />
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
          <Input.TextArea rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
