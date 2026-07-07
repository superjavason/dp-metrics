'use client';

import { useEffect, useState } from 'react';
import { Layout, Menu, Avatar, Dropdown, Tag, Spin } from 'antd';
import {
  ShopOutlined,
  DashboardOutlined,
  ExperimentOutlined,
  MessageOutlined,
  DatabaseOutlined,
  ApartmentOutlined,
  AuditOutlined,
  AlertOutlined,
  ApiOutlined,
  BarChartOutlined,
  LogoutOutlined,
  FundOutlined,
  TagsOutlined,
  FilterOutlined,
  TableOutlined,
  ClusterOutlined,
} from '@ant-design/icons';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/client';
import type { User } from '@/lib/types';

const ROLE_LABELS: Record<string, string> = { admin: '管理员', developer: '指标开发', analyst: '业务用户' };

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    api<User>('/api/auth/me')
      .then(setUser)
      .catch(() => {});
  }, []);

  if (!user) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }

  const isDev = user.role === 'admin' || user.role === 'developer';

  const items = [
    { key: '/market', icon: <ShopOutlined />, label: '指标市场' },
    { key: '/dashboard', icon: <DashboardOutlined />, label: '指标看板' },
    { key: '/analysis', icon: <ExperimentOutlined />, label: '自助分析' },
    { key: '/chat', icon: <MessageOutlined />, label: '智能问答' },
    ...(isDev
      ? [
          {
            key: 'dev',
            icon: <FundOutlined />,
            label: '指标开发',
            children: [
              { key: '/manage/metrics', icon: <BarChartOutlined />, label: '指标管理' },
              { key: '/manage/catalog', icon: <ApartmentOutlined />, label: '指标目录' },
              { key: '/manage/dimensions', icon: <TagsOutlined />, label: '维度管理' },
              { key: '/manage/windows', icon: <FilterOutlined />, label: '时间窗口' },
              { key: '/manage/models', icon: <TableOutlined />, label: '来源表管理' },
              { key: '/manage/datasources', icon: <DatabaseOutlined />, label: '数据源' },
            ],
          },
          {
            key: 'data',
            icon: <TableOutlined />,
            label: '数据加工',
            children: [
              { key: '/instances', icon: <BarChartOutlined />, label: '指标实例' },
              { key: '/datasets', icon: <DatabaseOutlined />, label: '主题数据集' },
              { key: '/push', icon: <ApiOutlined />, label: '企微推送' },
            ],
          },
        ]
      : []),
    {
      key: 'gov',
      icon: <ClusterOutlined />,
      label: '治理中心',
      children: [
        { key: '/approvals', icon: <AuditOutlined />, label: '审批中心' },
        { key: '/monitor', icon: <AlertOutlined />, label: '监控预警' },
        { key: '/api-service', icon: <ApiOutlined />, label: 'API 服务' },
      ],
    },
  ];

  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Sider width={220} theme="dark">
        <div style={{ height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <BarChartOutlined style={{ color: '#1677ff', fontSize: 22 }} />
          <span style={{ color: '#fff', fontSize: 17, fontWeight: 600 }}>东鹏指标平台</span>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[pathname]}
          defaultOpenKeys={['dev', 'data', 'gov']}
          items={items}
          onClick={({ key }) => {
            if (key.startsWith('/')) router.push(key);
          }}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header
          style={{
            background: '#fff',
            padding: '0 24px',
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            height: 56,
            borderBottom: '1px solid #f0f0f0',
          }}
        >
          <Dropdown
            menu={{
              items: [{ key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout }],
            }}
          >
            <div style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Avatar style={{ background: '#1677ff' }}>{user.name[0]}</Avatar>
              <span>{user.name}</span>
              <Tag color="blue">{ROLE_LABELS[user.role]}</Tag>
            </div>
          </Dropdown>
        </Layout.Header>
        <Layout.Content style={{ padding: 20 }}>{children}</Layout.Content>
      </Layout>
    </Layout>
  );
}
