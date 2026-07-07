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

// ============ 数据源与来源表 ============

export type DatasourceType = 'builtin' | 'postgres';

export interface Datasource {
  id: number;
  code: string;
  name: string;
  type: DatasourceType;
  host: string | null;
  port: number | null;
  username: string | null;
  password_enc: string | null; // AES 加密存储
  database: string | null;
  description: string;
  enabled: number;
  deleted: number;
  status?: string;
}

export interface ModelField {
  name: string;
  label: string;
  dataType: string;
  aggregatable: boolean; // 数值型可聚合（自动判断）
  ftype?: 'time' | 'dimension' | 'measure'; // 语义标注（可选）
}

// 来源表（数据模型）
export interface Model {
  id: number;
  code: string;
  datasource_id: number;
  name: string;
  table_name: string;
  time_field: string;
  description: string;
  fields: ModelField[];
  enabled: number;
  deleted: number;
}

// ============ 维度 ============

export interface Dimension {
  id: number;
  code: string;
  name: string;
  field: string; // 维度字段名（在事实表或维度表上）
  dim_model_id: number | null; // 为空=直接引用事实表字段；非空=独立维度表
  fact_key: string | null; // 表关联：事实表外键
  dim_key: string | null; // 表关联：维度表主键
  description: string;
  enabled: number;
  deleted: number;
}

export interface Qualifier {
  id: number;
  code: string;
  name: string;
  field: string;
  operator: string;
  value: string;
  description: string;
}

// ============ 时间窗口 ============

export type WindowType = 'NATURAL' | 'LAST_N_DAYS' | 'MTD' | 'QTD' | 'YTD' | 'ROLLING_N_MONTHS' | 'CUSTOM';

export interface TimeWindow {
  id: number;
  code: string;
  name: string;
  wtype: WindowType;
  n: number | null; // LAST_N_DAYS 的天数 / ROLLING_N_MONTHS 的月数
  custom_rule: string | null; // CUSTOM：起始日期表达式，如 -6M / -90D / Y_START / Q_START
  description: string;
  builtin: number; // 内置窗口不可删改
  enabled: number;
}

// ============ 过滤条件逻辑树 ============

export type FilterOp = '=' | '!=' | 'in' | 'not_in' | '>' | '<' | '>=' | '<=' | 'is_null' | 'is_not_null';

export interface FilterCondition {
  field: string;
  operator: FilterOp;
  value?: string; // in/not_in 逗号分隔；is_null 类无需
  dimension_id?: number | null; // 指定后表示字段来自该维度的维度表（表关联引用）
}

export interface FilterGroup {
  logic: 'AND' | 'OR';
  children: FilterNode[];
}

export type FilterNode = FilterGroup | FilterCondition;

export function isFilterGroup(n: FilterNode): n is FilterGroup {
  return (n as FilterGroup).logic !== undefined;
}

// ============ 指标 ============

export type MetricType = 'atomic' | 'derived' | 'composite';
export type MetricStatus = 'draft' | 'pending' | 'published' | 'offline';
export type SemanticType = 'flow' | 'stock';
export type Agg = 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN' | 'COUNT_DISTINCT' | 'EXPR';

export interface Metric {
  id: number;
  code: string;
  name: string;
  alias: string;
  type: MetricType;
  semantic_type: SemanticType; // 派生自动继承，衍生自动推断（可覆盖）
  catalog_id: number | null;
  model_id: number | null; // atomic
  agg: Agg | null; // atomic
  measure_expr: string | null; // atomic
  parent_metric_id: number | null; // derived：可引用原子或派生（链式）
  time_window_id: number | null; // derived/composite
  filter_tree: FilterNode | null; // derived
  formula: string | null; // composite
  custom_sql: string | null; // 手动调整后的查询逻辑
  manual_adjusted: number;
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

// ============ 查询 ============

export interface QueryRequest {
  codes: string[];
  dimensions?: string[];
  startDate?: string;
  endDate?: string;
  grain?: 'day' | 'week' | 'month' | 'year' | 'total';
  filters?: { dimension: string; values: string[] }[];
  compare?: 'yoy' | 'mom' | null;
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

// ============ 指标实例 ============

export interface MetricInstance {
  id: number;
  metric_id: number;
  base_month: string; // YYYY-MM
  mtd: number | null;
  qtd: number | null;
  ytd: number | null;
  computed_at: string;
}

// ============ 主题数据集与调度 ============

export interface Dataset {
  id: number;
  code: string;
  name: string;
  theme: string;
  description: string;
  metrics: { code: string; alias: string }[];
  dimensions: { code: string; alias: string }[];
  grain: 'day' | 'month' | 'year';
  filters: { dimension: string; values: string[] }[];
  range_days: number; // 数据范围：近N天
  schedule_cycle: 'day' | 'week' | 'month';
  schedule_time: string; // HH:mm
  schedule_day: number | null;
  published: number;
  result_table: string | null;
  owner: string;
  last_run_at: string | null;
  deleted: number;
}

export interface ScheduleTask {
  id: number;
  name: string;
  type: 'dataset' | 'push';
  target_id: number;
  cycle: 'day' | 'week' | 'month';
  time: string;
  day: number | null;
  enabled: number;
  paused: number;
  last_run_at: string | null;
  deleted: number;
}

// ============ 企微推送 ============

export interface PushConfig {
  id: number;
  code: string;
  name: string;
  description: string;
  metric_codes: string[];
  base_month: string;
  webhook_url: string;
  record_mapping: Record<string, string>; // 指标编码 → 智能表格记录ID
  field_mapping: Record<string, string>; // 周期(mtd/qtd/ytd) → 智能表格字段ID
  trigger_type: 'manual' | 'scheduled';
  enabled: number;
  deleted: number;
}

// ============ 其他 ============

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

export const STATUS_LABELS: Record<MetricStatus, string> = {
  draft: '草稿',
  pending: '待审批',
  published: '已发布',
  offline: '已下线',
};

export const TYPE_LABELS: Record<MetricType, string> = {
  atomic: '原子指标',
  derived: '派生指标',
  composite: '衍生指标',
};

export const SEMANTIC_LABELS: Record<SemanticType, string> = {
  flow: '流量型 Flow',
  stock: '存量型 Stock',
};

export const WINDOW_TYPE_LABELS: Record<WindowType, string> = {
  NATURAL: '自然周期',
  LAST_N_DAYS: '近N天',
  MTD: '月累计',
  QTD: '季累计',
  YTD: '年累计',
  ROLLING_N_MONTHS: '滚动N个月',
  CUSTOM: '自定义',
};

export const FILTER_OP_LABELS: Record<FilterOp, string> = {
  '=': '等于',
  '!=': '不等于',
  in: '包含于',
  not_in: '不包含于',
  '>': '大于',
  '<': '小于',
  '>=': '大于等于',
  '<=': '小于等于',
  is_null: '为空',
  is_not_null: '不为空',
};
