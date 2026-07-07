# 东鹏指标平台（DP Metrics）

参考袋鼠云智能指标 AIMetrics 与衡石指标管理平台设计的一体化企业指标平台。核心理念：**一处定义、多方使用、口径归一**。

## 功能总览

| 层 | 模块 |
|----|------|
| 应用层 | 指标市场 · 指标看板（经营驾驶舱）· 自助分析 · 智能问答（ChatBI）· 开放 API |
| 治理层 | 审批中心（发布审批/权限申请）· 监控预警 · 血缘分析 · 权限管理 |
| 定义层 | 指标管理（原子/派生/复合）· 维度管理 · 业务限定（修饰词）· 指标目录 |
| 数据层 | 数据源管理 · 数据模型 · 指标计算引擎（SQL 语义层） |

## 快速开始

```bash
pnpm install
pnpm dev        # http://localhost:3100
```

首次启动自动初始化 SQLite 数据库（`data/dp-metrics.db`），内置近两年东鹏销售演示数据（约 10 万行）与完整指标体系种子（7 原子 + 9 派生 + 3 复合指标）。

### 演示账号（密码均为 `dp123456`）

| 账号 | 角色 | 权限 |
|------|------|------|
| admin | 管理员 | 全部功能 + 审批 |
| developer | 指标开发 | 建模、定义指标、提交发布 |
| analyst | 业务用户 | 市场/分析/看板/问答，受限指标需申请权限 |

## 测试与构建

```bash
pnpm test       # 计算引擎/公式/问答/血缘 单元测试
pnpm build      # 生产构建
```

## 核心概念

- **原子指标**：模型 + 聚合方式 + 度量字段（如 `销售额 = SUM(amount)`）
- **派生指标**：原子指标 + 统计周期（近7天/月累计/年累计…）+ 业务限定（如 `现代商超销售额`）
- **复合指标**：公式引用其他指标（如 `毛利率 = ml / xse * 100`）
- **业务限定**：可复用的过滤条件（修饰词），全平台统一口径
- **血缘**：数据源 → 模型 → 原子 → 派生 → 复合 全链路可视化

## 开放 API

```bash
curl -X POST http://localhost:3100/api/open/v1/query \
  -H "Content-Type: application/json" \
  -H "X-API-Key: dpk_demo_1234567890abcdef" \
  -d '{"codes":["xse"],"dimensions":["region"],"grain":"total"}'
```

## 技术栈

Next.js 14（App Router 全栈）· TypeScript · Ant Design 5 · ECharts 5 · better-sqlite3 · vitest

产品设计文档见 `docs/superpowers/specs/2026-07-07-dp-metrics-design.md`。
