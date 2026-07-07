// 平台核心类型定义

export type Role = 'admin' | 'developer' | 'analyst';

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
}

export interface Catalog {
  id: number;
  name: string;
  parent_id: number | null;
  sort: number;
}

export interface Datasource {
  id: number;
  name: string;
  type: string;
  description: string;
  status: string;
}

export type FieldType = 'time' | 'dimension' | 'measure';

export interface ModelField {
  name: string;
  label: string;
  ftype: FieldType;
  dataType: string;
}

export interface Model {
  id: number;
  datasource_id: number;
  name: string;
  table_name: string;
  description: string;
  fields: ModelField[];
}

export interface Dimension {
  id: number;
  code: string;
  name: string;
  field: string; // 绑定的模型字段名
  description: string;
}

export interface Qualifier {
  id: number;
  code: string;
  name: string;
  field: string;
  operator: '=' | '!=' | 'in';
  value: string; // in 时为逗号分隔
  description: string;
}

export type MetricType = 'atomic' | 'derived' | 'composite';
export type MetricStatus = 'draft' | 'pending' | 'published' | 'offline';
// 统计周期：natural=自然周期(跟随查询)、last7d/last30d=近N天、mtd=月累计、ytd=年累计
export type TimePeriod = 'natural' | 'last7d' | 'last30d' | 'mtd' | 'ytd';
export type Agg = 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN' | 'COUNT_DISTINCT' | 'EXPR';

export interface Metric {
  id: number;
  code: string;
  name: string;
  alias: string; // 别名，逗号分隔，供智能问答匹配
  type: MetricType;
  catalog_id: number | null;
  model_id: number | null; // atomic 必填
  agg: Agg | null; // atomic
  measure_expr: string | null; // atomic: 字段名或聚合表达式(EXPR)
  parent_metric_id: number | null; // derived: 引用的原子指标
  time_period: TimePeriod;
  qualifier_ids: number[]; // derived: 业务限定
  formula: string | null; // composite: 如 (ml / xse) * 100
  unit: string;
  decimals: number;
  description: string;
  owner: string;
  visibility: 'public' | 'restricted';
  status: MetricStatus;
  dimension_codes: string[];
  created_at: string;
  updated_at: string;
}

export interface QueryRequest {
  codes: string[]; // 指标编码
  dimensions?: string[]; // 分组维度 code
  startDate?: string; // YYYY-MM-DD
  endDate?: string;
  grain?: 'day' | 'week' | 'month' | 'year' | 'total'; // total=不按时间分组
  filters?: { dimension: string; values: string[] }[];
  compare?: 'yoy' | 'mom' | null; // 同比/环比（仅 total 快照模式）
  limit?: number;
}

export interface QueryResultRow {
  [key: string]: string | number | null;
}

export interface QueryResult {
  columns: { key: string; title: string; isMetric: boolean }[];
  rows: QueryResultRow[];
  sql?: string[];
}

export interface ApprovalItem {
  id: number;
  type: 'publish' | 'access';
  metric_id: number;
  applicant_id: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  approver_id: number | null;
  comment: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface AlertRule {
  id: number;
  metric_id: number;
  name: string;
  condition: 'gt' | 'lt' | 'yoy_up' | 'yoy_down';
  threshold: number;
  enabled: number;
}

export interface AlertRecord {
  id: number;
  rule_id: number;
  metric_id: number;
  value: number;
  message: string;
  level: 'warning' | 'critical';
  triggered_at: string;
}

export const PERIOD_LABELS: Record<TimePeriod, string> = {
  natural: '自然周期',
  last7d: '近7天',
  last30d: '近30天',
  mtd: '月累计',
  ytd: '年累计',
};

export const STATUS_LABELS: Record<MetricStatus, string> = {
  draft: '草稿',
  pending: '待审批',
  published: '已发布',
  offline: '已下线',
};

export const TYPE_LABELS: Record<MetricType, string> = {
  atomic: '原子指标',
  derived: '派生指标',
  composite: '复合指标',
};
