'use client';

import { useEffect, useState } from 'react';
import { Table, Tag, Typography } from 'antd';
import { api } from '@/lib/client';

const FTYPE_META: Record<string, { label: string; color: string }> = {
  time: { label: '时间', color: 'orange' },
  dimension: { label: '维度', color: 'blue' },
  measure: { label: '度量', color: 'green' },
};

export default function ModelsPage() {
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    api<any[]>('/api/models').then(setRows);
  }, []);

  return (
    <div className="page-card">
      <Typography.Title level={5}>数据模型</Typography.Title>
      <Typography.Paragraph type="secondary">
        将物理表注册为语义模型，为字段标注时间/维度/度量类型。指标只能基于模型定义，保证语义统一。
      </Typography.Paragraph>
      <Table
        rowKey="id"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '模型名称', dataIndex: 'name', width: 180 },
          { title: '物理表', dataIndex: 'table_name', width: 160, render: (v) => <Typography.Text code>{v}</Typography.Text> },
          { title: '说明', dataIndex: 'description' },
        ]}
        expandable={{
          defaultExpandAllRows: true,
          expandedRowRender: (r) => (
            <Table
              rowKey="name"
              size="small"
              dataSource={r.fields}
              pagination={false}
              columns={[
                { title: '字段名', dataIndex: 'name', width: 160, render: (v) => <Typography.Text code>{v}</Typography.Text> },
                { title: '中文名', dataIndex: 'label', width: 160 },
                {
                  title: '字段类型',
                  dataIndex: 'ftype',
                  width: 120,
                  render: (v) => <Tag color={FTYPE_META[v]?.color}>{FTYPE_META[v]?.label}</Tag>,
                },
                { title: '数据类型', dataIndex: 'dataType', width: 120 },
              ]}
            />
          ),
        }}
      />
    </div>
  );
}
