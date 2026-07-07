'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Input, Modal, Popconfirm, Select, Space, Tree, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '@/lib/client';

export default function CatalogPage() {
  const [catalogs, setCatalogs] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<any | null>(null);

  const load = useCallback(() => {
    api<any[]>('/api/catalogs').then(setCatalogs);
    api<any[]>('/api/metrics').then(setMetrics);
  }, []);

  useEffect(load, [load]);

  const metricCount = (id: number): number => metrics.filter((m) => m.catalog_id === id).length;

  const buildTree = (parent: number | null): any[] =>
    catalogs
      .filter((c) => (c.parent_id ?? null) === parent)
      .map((c) => ({
        key: c.id,
        title: (
          <Space>
            <span>
              {c.name}
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                （{metricCount(c.id)} 个指标）
              </Typography.Text>
            </span>
            <a
              onClick={(e) => {
                e.stopPropagation();
                setRenaming(c);
                setName(c.name);
              }}
            >
              重命名
            </a>
            <Popconfirm
              title="确认删除该目录？"
              onConfirm={async () => {
                try {
                  await api(`/api/catalogs/${c.id}`, { method: 'DELETE' });
                  message.success('已删除');
                  load();
                } catch (err) {
                  message.error((err as Error).message);
                }
              }}
            >
              <a style={{ color: '#ff4d4f' }} onClick={(e) => e.stopPropagation()}>
                删除
              </a>
            </Popconfirm>
          </Space>
        ),
        children: buildTree(c.id),
      }));

  const create = async () => {
    if (!name.trim()) {
      message.warning('请输入目录名称');
      return;
    }
    try {
      if (renaming) {
        await api(`/api/catalogs/${renaming.id}`, { method: 'PUT', body: JSON.stringify({ name }) });
        message.success('已重命名');
      } else {
        await api('/api/catalogs', { method: 'POST', body: JSON.stringify({ name, parent_id: parentId }) });
        message.success('目录已创建');
      }
      setModalOpen(false);
      setRenaming(null);
      setName('');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <div className="page-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Typography.Title level={5} style={{ margin: 0 }}>
          指标目录（主题域）
        </Typography.Title>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setName('');
            setParentId(null);
            setModalOpen(true);
          }}
        >
          新建目录
        </Button>
      </div>
      <Tree treeData={buildTree(null)} defaultExpandAll blockNode style={{ fontSize: 14 }} />
      <Modal
        title={renaming ? '重命名目录' : '新建目录'}
        open={modalOpen || !!renaming}
        onOk={create}
        onCancel={() => {
          setModalOpen(false);
          setRenaming(null);
        }}
        okText="保存"
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input placeholder="目录名称" value={name} onChange={(e) => setName(e.target.value)} />
          {!renaming && (
            <Select
              placeholder="父级目录（不选则为根目录）"
              allowClear
              style={{ width: '100%' }}
              value={parentId ?? undefined}
              onChange={(v) => setParentId(v ?? null)}
              options={catalogs.map((c) => ({ label: c.name, value: c.id }))}
            />
          )}
        </Space>
      </Modal>
    </div>
  );
}
