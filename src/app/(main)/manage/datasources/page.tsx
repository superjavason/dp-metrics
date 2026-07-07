'use client';

import { useEffect, useState } from 'react';
import { Badge, Table, Typography } from 'antd';
import { DatabaseOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function DatasourcesPage() {
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    api<any[]>('/api/datasources').then(setRows);
  }, []);

  return (
    <div className="page-card">
      <Typography.Title level={5}>数据源管理</Typography.Title>
      <Typography.Paragraph type="secondary">
        演示环境内置「东鹏数据仓库」（SQLite 模拟数仓）。生产环境可扩展 MySQL / ClickHouse / StarRocks 等连接器。
      </Typography.Paragraph>
      <Table
        rowKey="id"
        dataSource={rows}
        pagination={false}
        columns={[
          {
            title: '数据源名称',
            dataIndex: 'name',
            render: (v) => (
              <span>
                <DatabaseOutlined style={{ marginRight: 8, color: '#1677ff' }} />
                {v}
              </span>
            ),
          },
          { title: '类型', dataIndex: 'type', width: 120 },
          { title: '说明', dataIndex: 'description' },
          { title: '模型数', dataIndex: 'model_count', width: 100 },
          {
            title: '连接状态',
            dataIndex: 'status',
            width: 120,
            render: (v) => (v === 'connected' ? <Badge status="success" text="已连接" /> : <Badge status="error" text="未连接" />),
          },
        ]}
      />
    </div>
  );
}
