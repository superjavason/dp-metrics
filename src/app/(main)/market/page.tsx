'use client';

import { useEffect, useMemo, useState } from 'react';
import { Col, Empty, Input, Row, Spin, Tag, Tree, Typography, message, Tooltip } from 'antd';
import { StarFilled, StarOutlined, LockOutlined, SearchOutlined } from '@ant-design/icons';
import { useRouter } from 'next/navigation';
import { api, fmtNum, rateText } from '@/lib/client';
import { TYPE_LABELS } from '@/lib/types';

interface MetricItem {
  id: number;
  code: string;
  name: string;
  type: 'atomic' | 'derived' | 'composite';
  unit: string;
  decimals: number;
  description: string;
  catalog_id: number | null;
  visibility: string;
  favorite: boolean;
  accessible: boolean;
  owner: string;
}

const TYPE_COLORS: Record<string, string> = { atomic: 'blue', derived: 'green', composite: 'purple' };

export default function MarketPage() {
  const [metrics, setMetrics] = useState<MetricItem[]>([]);
  const [catalogs, setCatalogs] = useState<any[]>([]);
  const [snapshots, setSnapshots] = useState<Record<string, any>>({});
  const [keyword, setKeyword] = useState('');
  const [selectedCatalog, setSelectedCatalog] = useState<number | null>(null);
  const [onlyFav, setOnlyFav] = useState(false);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    Promise.all([api<MetricItem[]>('/api/metrics?market=1'), api<any[]>('/api/catalogs')])
      .then(([ms, cs]) => {
        setMetrics(ms);
        setCatalogs(cs);
        setLoading(false);
        const codes = ms.filter((m) => m.accessible).map((m) => m.code);
        if (codes.length) {
          api<Record<string, any>>('/api/metrics/snapshots', { method: 'POST', body: JSON.stringify({ codes: codes.slice(0, 50) }) })
            .then(setSnapshots)
            .catch(() => {});
        }
      })
      .catch((e) => message.error(e.message));
  }, []);

  const treeData = useMemo(() => {
    const roots = catalogs.filter((c) => !c.parent_id);
    const build = (node: any): any => ({
      title: node.name,
      key: node.id,
      children: catalogs.filter((c) => c.parent_id === node.id).map(build),
    });
    return [{ title: '全部指标', key: 0, children: roots.map(build) }];
  }, [catalogs]);

  // 目录含子目录的指标聚合
  const catalogDescendants = useMemo(() => {
    const map = new Map<number, number[]>();
    const collect = (id: number): number[] => {
      if (map.has(id)) return map.get(id)!;
      const children = catalogs.filter((c) => c.parent_id === id);
      const all = [id, ...children.flatMap((c) => collect(c.id))];
      map.set(id, all);
      return all;
    };
    catalogs.forEach((c) => collect(c.id));
    return map;
  }, [catalogs]);

  const filtered = metrics.filter((m) => {
    if (onlyFav && !m.favorite) return false;
    if (selectedCatalog && !(catalogDescendants.get(selectedCatalog) || []).includes(m.catalog_id ?? -1)) return false;
    if (keyword && !`${m.name}${m.code}${m.description}`.includes(keyword)) return false;
    return true;
  });

  const toggleFav = async (m: MetricItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const r = await api<{ favorite: boolean }>('/api/favorites', { method: 'POST', body: JSON.stringify({ metric_id: m.id }) });
      setMetrics((prev) => prev.map((x) => (x.id === m.id ? { ...x, favorite: r.favorite } : x)));
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  if (loading) return <Spin style={{ display: 'block', margin: '100px auto' }} size="large" />;

  return (
    <Row gutter={16}>
      <Col span={5}>
        <div className="page-card">
          <Typography.Title level={5}>指标目录</Typography.Title>
          <Tree
            treeData={treeData}
            defaultExpandAll
            selectedKeys={selectedCatalog ? [selectedCatalog] : [0]}
            onSelect={(keys) => setSelectedCatalog(keys[0] === 0 ? null : (keys[0] as number))}
          />
        </div>
      </Col>
      <Col span={19}>
        <div className="page-card" style={{ marginBottom: 16, display: 'flex', gap: 16, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined />}
            placeholder="搜索指标名称、编码、口径说明"
            allowClear
            style={{ width: 320 }}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Tag.CheckableTag checked={onlyFav} onChange={setOnlyFav} style={{ fontSize: 13, padding: '4px 12px' }}>
            <StarFilled style={{ color: onlyFav ? undefined : '#faad14' }} /> 只看收藏
          </Tag.CheckableTag>
          <Typography.Text type="secondary">共 {filtered.length} 个已发布指标</Typography.Text>
        </div>
        {filtered.length === 0 ? (
          <Empty description="暂无符合条件的指标" style={{ marginTop: 80 }} />
        ) : (
          <Row gutter={[16, 16]}>
            {filtered.map((m) => {
              const snap = snapshots[m.code];
              const yoy = rateText(snap?.yoy);
              return (
                <Col span={8} key={m.id}>
                  <div className="metric-card" onClick={() => router.push(`/metrics/${m.id}`)}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <Typography.Text strong style={{ fontSize: 15 }}>
                          {m.name}
                        </Typography.Text>
                        {m.visibility === 'restricted' && (
                          <Tooltip title={m.accessible ? '受限指标（已授权）' : '受限指标，需申请权限'}>
                            <LockOutlined style={{ marginLeft: 6, color: '#faad14' }} />
                          </Tooltip>
                        )}
                        <div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {m.code}
                          </Typography.Text>
                        </div>
                      </div>
                      <span onClick={(e) => toggleFav(m, e)} style={{ fontSize: 16 }}>
                        {m.favorite ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined style={{ color: '#bbb' }} />}
                      </span>
                    </div>
                    <div style={{ margin: '12px 0', minHeight: 40 }}>
                      {!m.accessible ? (
                        <Typography.Text type="secondary">*** 需申请权限 ***</Typography.Text>
                      ) : snap ? (
                        <>
                          <span style={{ fontSize: 24, fontWeight: 600 }}>{fmtNum(snap.value, m.unit, m.decimals)}</span>
                          {snap.yoy !== null && snap.yoy !== undefined && (
                            <span style={{ marginLeft: 12, color: yoy.color, fontSize: 13 }}>同比 {yoy.text}</span>
                          )}
                        </>
                      ) : (
                        <Spin size="small" />
                      )}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Tag color={TYPE_COLORS[m.type]}>{TYPE_LABELS[m.type]}</Tag>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        负责人：{m.owner}
                      </Typography.Text>
                    </div>
                  </div>
                </Col>
              );
            })}
          </Row>
        )}
      </Col>
    </Row>
  );
}
