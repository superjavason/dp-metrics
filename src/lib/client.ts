'use client';

// 前端统一请求封装：非 0 code 抛错，401 跳登录
export async function api<T = any>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await res.json().catch(() => ({ code: 1, message: `请求失败(${res.status})` }));
  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
    throw new Error('未登录');
  }
  if (body.code !== 0) throw new Error(body.message || '请求失败');
  return body.data as T;
}

// 数值格式化：大数用 万/亿
export function fmtNum(v: number | null | undefined, unit = '', decimals = 0): string {
  if (v === null || v === undefined) return '-';
  let s: string;
  if (Math.abs(v) >= 100000000) s = (v / 100000000).toFixed(2) + '亿';
  else if (Math.abs(v) >= 10000) s = (v / 10000).toFixed(2) + '万';
  else s = v.toLocaleString('zh-CN', { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
  return unit ? `${s} ${unit}` : s;
}

// 同环比标签
export function rateText(rate: number | null | undefined): { text: string; color: string } {
  if (rate === null || rate === undefined) return { text: '-', color: '#999' };
  const up = rate >= 0;
  return { text: `${up ? '+' : ''}${rate}%`, color: up ? '#cf1322' : '#3f8600' };
}
