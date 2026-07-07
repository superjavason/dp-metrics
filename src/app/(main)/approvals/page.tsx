'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Input, Modal, Space, Table, Tabs, Tag, Typography, message } from 'antd';
import { api } from '@/lib/client';

const STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: '待审批', color: 'processing' },
  approved: { label: '已通过', color: 'success' },
  rejected: { label: '已驳回', color: 'error' },
};

export default function ApprovalsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [me, setMe] = useState<any>(null);
  const [tab, setTab] = useState('pending');
  const [deciding, setDeciding] = useState<{ item: any; action: 'approve' | 'reject' } | null>(null);
  const [comment, setComment] = useState('');

  const load = useCallback(() => {
    api<any[]>('/api/approvals').then(setRows);
  }, []);

  useEffect(() => {
    load();
    api('/api/auth/me').then(setMe);
  }, [load]);

  const decide = async () => {
    if (!deciding) return;
    try {
      await api(`/api/approvals/${deciding.item.id}`, {
        method: 'POST',
        body: JSON.stringify({ action: deciding.action, comment }),
      });
      message.success(deciding.action === 'approve' ? '已通过' : '已驳回');
      setDeciding(null);
      setComment('');
      load();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const filtered = rows.filter((r) => (tab === 'pending' ? r.status === 'pending' : r.status !== 'pending'));

  return (
    <div className="page-card">
      <Typography.Title level={5}>审批中心</Typography.Title>
      <Typography.Paragraph type="secondary">
        {me?.role === 'admin' ? '作为管理员，您可以处理指标发布审批与权限申请。' : '这里展示您发起的审批申请及处理进度。'}
      </Typography.Paragraph>
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'pending', label: `待处理（${rows.filter((r) => r.status === 'pending').length}）` },
          { key: 'done', label: '已处理' },
        ]}
      />
      <Table
        rowKey="id"
        size="middle"
        dataSource={filtered}
        pagination={{ pageSize: 15 }}
        columns={[
          { title: '单号', dataIndex: 'id', width: 70 },
          {
            title: '类型',
            dataIndex: 'type',
            width: 110,
            render: (v) => (v === 'publish' ? <Tag color="blue">指标发布</Tag> : <Tag color="orange">权限申请</Tag>),
          },
          {
            title: '指标',
            render: (_, r) => (
              <span>
                {r.metric_name} <Typography.Text type="secondary">（{r.metric_code}）</Typography.Text>
              </span>
            ),
          },
          { title: '申请人', dataIndex: 'applicant_name', width: 100 },
          { title: '申请原因', dataIndex: 'reason', ellipsis: true },
          {
            title: '状态',
            dataIndex: 'status',
            width: 100,
            render: (v) => <Tag color={STATUS_META[v].color}>{STATUS_META[v].label}</Tag>,
          },
          { title: '申请时间', dataIndex: 'created_at', width: 165, render: (v) => v?.slice(0, 19).replace('T', ' ') },
          ...(me?.role === 'admin'
            ? [
                {
                  title: '操作',
                  width: 140,
                  render: (_: any, r: any) =>
                    r.status === 'pending' ? (
                      <Space>
                        <Button size="small" type="primary" onClick={() => setDeciding({ item: r, action: 'approve' })}>
                          通过
                        </Button>
                        <Button size="small" danger onClick={() => setDeciding({ item: r, action: 'reject' })}>
                          驳回
                        </Button>
                      </Space>
                    ) : (
                      r.comment || '-'
                    ),
                },
              ]
            : [
                {
                  title: '审批意见',
                  dataIndex: 'comment',
                  width: 160,
                  render: (v: string) => v || '-',
                },
              ]),
        ]}
      />
      <Modal
        title={deciding?.action === 'approve' ? '通过审批' : '驳回审批'}
        open={!!deciding}
        onOk={decide}
        onCancel={() => setDeciding(null)}
        okText="确认"
      >
        <Typography.Paragraph>
          {deciding?.item.type === 'publish' ? '指标发布申请' : '权限申请'}：{deciding?.item.metric_name}
        </Typography.Paragraph>
        <Input.TextArea rows={3} placeholder="审批意见（选填）" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Modal>
    </div>
  );
}
