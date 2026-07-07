// 时间窗口解析：根据窗口定义 + 基准日期计算 [start, end] 区间
import type { TimeWindow } from './types';

export function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return fmtDate(d);
}

export function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setMonth(d.getMonth() + months);
  return fmtDate(d);
}

export function shiftYear(dateStr: string, years: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setFullYear(d.getFullYear() + years);
  return fmtDate(d);
}

// 月末日期（传入 YYYY-MM）
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m, 0); // 下月第0天=当月最后一天
  return fmtDate(d);
}

export function monthStart(dateStr: string): string {
  return dateStr.slice(0, 8) + '01';
}

export function quarterStart(dateStr: string): string {
  const m = Number(dateStr.slice(5, 7));
  const qm = Math.floor((m - 1) / 3) * 3 + 1;
  return `${dateStr.slice(0, 5)}${String(qm).padStart(2, '0')}-01`;
}

export function yearStart(dateStr: string): string {
  return dateStr.slice(0, 5) + '01-01';
}

// 解析自定义起始规则：-6M(前推6个月) / -90D(前推90天) / M_START / Q_START / Y_START
export function resolveCustomRule(rule: string, end: string): string {
  const trimmed = rule.trim().toUpperCase();
  if (trimmed === 'M_START') return monthStart(end);
  if (trimmed === 'Q_START') return quarterStart(end);
  if (trimmed === 'Y_START') return yearStart(end);
  const m = trimmed.match(/^-(\d+)([DM])$/);
  if (m) {
    const n = Number(m[1]);
    return m[2] === 'D' ? addDays(end, -n) : addDays(addMonths(monthStart(end), -n), 0);
  }
  throw new Error(`无法解析自定义时间窗口规则：${rule}（支持 -6M / -90D / M_START / Q_START / Y_START）`);
}

// 根据时间窗口计算区间；NATURAL 返回 null 表示跟随查询范围
export function resolveWindow(w: Pick<TimeWindow, 'wtype' | 'n' | 'custom_rule'>, end: string): { start: string; end: string } | null {
  switch (w.wtype) {
    case 'NATURAL':
      return null;
    case 'LAST_N_DAYS':
      return { start: addDays(end, -((w.n || 30) - 1)), end };
    case 'MTD':
      return { start: monthStart(end), end };
    case 'QTD':
      return { start: quarterStart(end), end };
    case 'YTD':
      return { start: yearStart(end), end };
    case 'ROLLING_N_MONTHS': {
      // 过去 N 个月：从 (基准月 - N + 1) 月的 1 日起至基准日
      const start = addMonths(monthStart(end), -((w.n || 12) - 1));
      return { start, end };
    }
    case 'CUSTOM':
      return { start: resolveCustomRule(w.custom_rule || 'M_START', end), end };
    default:
      throw new Error(`不支持的时间窗口类型：${w.wtype}`);
  }
}

// 上一同比区间（去年同期）
export function yoyWindow(win: { start: string; end: string }): { start: string; end: string } {
  return { start: shiftYear(win.start, -1), end: shiftYear(win.end, -1) };
}

// 上一环比区间（等长前移）
export function momWindow(win: { start: string; end: string }): { start: string; end: string } {
  const days = Math.round((new Date(win.end).getTime() - new Date(win.start).getTime()) / 86400000) + 1;
  return { start: addDays(win.start, -days), end: addDays(win.end, -days) };
}
