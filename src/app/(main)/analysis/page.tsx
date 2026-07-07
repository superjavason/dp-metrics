'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Col, DatePicker, Empty, Radio, Row, Select, Space, Spin, Table, Typography, message } from 'antd';
import { DownloadOutlined, PlayCircleOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import EChart from '@/components/EChart';
import { api } from '@/lib/client';

export default function AnalysisPage() {
  const [metrics, setMetrics] = useState<any[]>([]);
  const [dims, setDims] = useState<any[]>([]);
  const [codes, setCodes] = useState<string[]>(['xse']);
  const [groupDims, setGroupDims] = useState<string[]>([]);
  const [grain, setGrain] = useState<'day' | 'week' | 'month' | 'year' | 'total'>('day');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(30, 'day'), dayjs().subtract(1, 'day')]);
  const [filterDim, setFilterDim] = useState<string | undefined>();
  const [filterValues, setFilterValues] = useState<string[]>([]);
  const [dimValues, setDimValues] = useState<string[]>([]);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [chartMode, setChartMode] = useState<'line' | 'bar'>('line');

  useEffect(() => {
    api<any[]>('/api/metrics?market=1').then((ms) => setMetrics(ms.filter((m) => m.accessible)));
    api<any[]>('/api/dimensions').then(setDims);
  }, []);

  useEffect(() => {
    if (!filterDim) {
      setDimValues([]);
      setFilterValues([]);
      return;
    }
    api<string[]>(`/api/dimensions/${filterDim}/values`).then(setDimValues).catch(() => {});
  }, [filterDim]);

  const run = async () => {
    if (codes.length === 0) {
      message.warning('请至少选择一个指标');
      return;
    }
    setLoading(true);
    try {
      const res = await api('/api/query', {
        method: 'POST',
        body: JSON.stringify({
          codes,
          dimensions: groupDims,
          startDate: range[0].format('YYYY-MM-DD'),
          endDate: range[1].format('YYYY-MM-DD'),
          grain,
          filters: filterDim && filterValues.length ? [{ dimension: filterDim, values: filterValues }] : [],
        }),
      });
      setResult(res);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const columns = useMemo(
    () =>
      (result?.columns || []).map((c: any) => ({
        title: c.title,
        dataIndex: c.key,
        key: c.key,
        render: (v: any) => (v === null || v === undefined ? '-' : typeof v === 'number' ? v.toLocaleString('zh-CN') : v),
      })),
    [result]
  );

  const chartOption = useMemo(() => {
    if (!result || result.rows.length === 0) return null;
    const metricCols = result.columns.filter((c: any) => c.isMetric);
    if (grain === 'total') {
      // 分组柱状图（第一维度为 X 轴）
      const dimKey = groupDims[0];
      const xData = dimKey ? result.rows.map((r: any) => r[dimKey]) : ['汇总'];
      return {
        tooltip: { trigger: 'axis' },
        legend: { top: 0 },
        grid: { left: 70, right: 20, top: 40, bottom: 40 },
        xAxis: { type: 'category', data: xData },
        yAxis: { type: 'value' },
        series: metricCols.map((mc: any) => ({
          name: mc.title,
          type: 'bar',
          data: result.rows.map((r: any) => r[mc.key]),
        })),
      } as any;
    }
    const times = Array.from(new Set(result.rows.map((r: any) => r._time))).sort();
    const series: any[] = [];
    if (groupDims.length > 0) {
      const dimKey = groupDims[0];
      const groups = Array.from(new Set(result.rows.map((r: any) => r[dimKey])));
      for (const mc of metricCols) {
        for (const g of groups) {
          series.push({
            name: metricCols.length > 1 ? `${g}-${mc.title}` : String(g),
            type: chartMode,
            smooth: true,
            showSymbol: false,
            data: times.map((t) => result.rows.find((r: any) => r._time === t && r[dimKey] === g)?.[mc.key] ?? null),
          });
        }
      }
    } else {
      for (const mc of metricCols) {
        series.push({
          name: mc.title,
          type: chartMode,
          smooth: true,
          showSymbol: false,
          data: times.map((t) => result.rows.find((r: any) => r._time === t)?.[mc.key] ?? null),
        });
      }
    }
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0, type: 'scroll' },
      grid: { left: 70, right: 20, top: 40, bottom: 40 },
      xAxis: { type: 'category', data: times },
      yAxis: { type: 'value' },
      series,
    } as any;
  }, [result, grain, groupDims, chartMode]);

  const exportCsv = () => {
    if (!result) return;
    const header = result.columns.map((c: any) => c.title).join(',');
    const lines = result.rows.map((r: any) => result.columns.map((c: any) => r[c.key] ?? '').join(','));
    const csv = '﻿' + [header, ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `指标分析_${dayjs().format('YYYYMMDD_HHmmss')}.csv`;
    a.click();
  };

  return (
    <div>
      <div className="page-card" style={{ marginBottom: 16 }}>
        <Typography.Title level={5} style={{ marginBottom: 16 }}>
          自助分析
        </Typography.Title>
        <Row gutter={[16, 12]}>
          <Col span={8}>
            <Typography.Text type="secondary">指标（可多选）</Typography.Text>
            <Select
              mode="multiple"
              style={{ width: '100%', marginTop: 4 }}
              placeholder="选择指标"
              value={codes}
              onChange={setCodes}
              maxCount={5}
              optionFilterProp="label"
              options={metrics.map((m) => ({ label: `${m.name}（${m.code}）`, value: m.code }))}
            />
          </Col>
          <Col span={6}>
            <Typography.Text type="secondary">分组维度</Typography.Text>
            <Select
              mode="multiple"
              style={{ width: '100%', marginTop: 4 }}
              placeholder="不分组"
              value={groupDims}
              onChange={setGroupDims}
              maxCount={2}
              options={dims.map((d) => ({ label: d.name, value: d.code }))}
            />
          </Col>
          <Col span={10}>
            <Typography.Text type="secondary">时间范围与粒度</Typography.Text>
            <Space style={{ width: '100%', marginTop: 4 }}>
              <DatePicker.RangePicker value={range} onChange={(v) => v && setRange(v as [Dayjs, Dayjs])} allowClear={false} />
              <Radio.Group value={grain} onChange={(e) => setGrain(e.target.value)} optionType="button" size="middle">
                <Radio value="day">日</Radio>
                <Radio value="week">周</Radio>
                <Radio value="month">月</Radio>
                <Radio value="year">年</Radio>
                <Radio value="total">汇总</Radio>
              </Radio.Group>
            </Space>
          </Col>
          <Col span={8}>
            <Typography.Text type="secondary">筛选</Typography.Text>
            <Space.Compact style={{ width: '100%', marginTop: 4 }}>
              <Select
                placeholder="筛选维度"
                allowClear
                style={{ width: '40%' }}
                value={filterDim}
                onChange={setFilterDim}
                options={dims.map((d) => ({ label: d.name, value: d.code }))}
              />
              <Select
                mode="multiple"
                placeholder="选择值"
                style={{ width: '60%' }}
                value={filterValues}
                onChange={setFilterValues}
                options={dimValues.map((v) => ({ label: v, value: v }))}
              />
            </Space.Compact>
          </Col>
          <Col span={16} style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <Button type="primary" icon={<PlayCircleOutlined />} onClick={run} loading={loading}>
              查询
            </Button>
            <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={!result || result.rows.length === 0}>
              导出 CSV
            </Button>
            {grain !== 'total' && (
              <Radio.Group value={chartMode} onChange={(e) => setChartMode(e.target.value)} optionType="button" size="small">
                <Radio value="line">折线</Radio>
                <Radio value="bar">柱状</Radio>
              </Radio.Group>
            )}
          </Col>
        </Row>
      </div>

      <div className="page-card" style={{ marginBottom: 16 }}>
        {loading ? (
          <Spin style={{ display: 'block', margin: '60px auto' }} />
        ) : !result || result.rows.length === 0 ? (
          <Empty description="暂无数据，请调整查询条件" />
        ) : (
          chartOption && <EChart option={chartOption} height={380} />
        )}
      </div>

      {result && result.rows.length > 0 && (
        <div className="page-card">
          <Table
            size="small"
            rowKey={(_, i) => String(i)}
            columns={columns}
            dataSource={result.rows}
            pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 行` }}
            scroll={{ x: 'max-content' }}
          />
        </div>
      )}
    </div>
  );
}
