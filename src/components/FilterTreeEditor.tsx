'use client';

// 过滤条件逻辑树编辑器：支持 AND/OR 嵌套、10 种操作符、维度表字段（表关联引用）
import { Button, Input, Select, Space, Tag } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { FILTER_OP_LABELS } from '@/lib/types';

export interface FieldOption {
  label: string;
  field: string;
  dimension_id?: number; // 来自维度表
}

interface Props {
  value?: any; // FilterNode (group)
  onChange?: (v: any) => void;
  fieldOptions: FieldOption[];
}

const OPS = Object.entries(FILTER_OP_LABELS).map(([v, l]) => ({ value: v, label: `${l} (${v})` }));

function emptyCond() {
  return { field: '', operator: '=', value: '' };
}

export default function FilterTreeEditor({ value, onChange, fieldOptions }: Props) {
  const root = value && value.logic ? value : { logic: 'AND', children: [] };

  const update = (next: any) => onChange?.(next.children.length === 0 ? null : next);

  const renderGroup = (group: any, path: number[], depth: number) => {
    const setGroup = (mutate: (g: any) => void) => {
      const next = JSON.parse(JSON.stringify(root));
      let cur = next;
      for (const i of path) cur = cur.children[i];
      mutate(cur);
      update(next);
    };

    return (
      <div
        style={{
          border: '1px dashed #d9d9d9',
          borderRadius: 8,
          padding: 10,
          marginTop: depth ? 8 : 0,
          background: depth % 2 ? '#fafafa' : '#fff',
        }}
      >
        <Space style={{ marginBottom: 8 }}>
          <Select
            size="small"
            value={group.logic}
            style={{ width: 90 }}
            options={[
              { value: 'AND', label: 'AND 且' },
              { value: 'OR', label: 'OR 或' },
            ]}
            onChange={(v) => setGroup((g) => (g.logic = v))}
          />
          <Button size="small" icon={<PlusOutlined />} onClick={() => setGroup((g) => g.children.push(emptyCond()))}>
            条件
          </Button>
          <Button size="small" icon={<PlusOutlined />} onClick={() => setGroup((g) => g.children.push({ logic: 'OR', children: [emptyCond()] }))}>
            子组
          </Button>
          {depth > 0 && (
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => {
                const next = JSON.parse(JSON.stringify(root));
                let parent = next;
                for (const i of path.slice(0, -1)) parent = parent.children[i];
                parent.children.splice(path[path.length - 1], 1);
                update(next);
              }}
            />
          )}
        </Space>
        {group.children.map((child: any, idx: number) =>
          child.logic ? (
            <div key={idx}>{renderGroup(child, [...path, idx], depth + 1)}</div>
          ) : (
            <Space key={idx} style={{ display: 'flex', marginBottom: 6 }} align="baseline">
              <Select
                size="small"
                showSearch
                placeholder="字段"
                style={{ width: 200 }}
                optionFilterProp="label"
                value={child.dimension_id ? `dim:${child.dimension_id}` : child.field || undefined}
                options={fieldOptions.map((f) => ({
                  label: f.dimension_id ? `${f.label}（维度表）` : f.label,
                  value: f.dimension_id ? `dim:${f.dimension_id}` : f.field,
                }))}
                onChange={(v) =>
                  setGroup((g) => {
                    const c = g.children[idx];
                    if (String(v).startsWith('dim:')) {
                      const dimId = Number(String(v).slice(4));
                      const opt = fieldOptions.find((f) => f.dimension_id === dimId)!;
                      c.dimension_id = dimId;
                      c.field = opt.field;
                    } else {
                      delete c.dimension_id;
                      c.field = v;
                    }
                  })
                }
              />
              <Select
                size="small"
                style={{ width: 150 }}
                value={child.operator}
                options={OPS}
                onChange={(v) => setGroup((g) => (g.children[idx].operator = v))}
              />
              {!['is_null', 'is_not_null'].includes(child.operator) && (
                <Input
                  size="small"
                  style={{ width: 200 }}
                  placeholder={['in', 'not_in'].includes(child.operator) ? '多值用逗号分隔' : '值'}
                  value={child.value}
                  onChange={(e) => setGroup((g) => (g.children[idx].value = e.target.value))}
                />
              )}
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                onClick={() => setGroup((g) => g.children.splice(idx, 1))}
              />
            </Space>
          )
        )}
        {group.children.length === 0 && <Tag>无条件</Tag>}
      </div>
    );
  };

  return renderGroup(root, [], 0);
}
