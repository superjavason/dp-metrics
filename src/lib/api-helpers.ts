import { NextResponse } from 'next/server';
import { currentUser } from './auth';
import type { Role, User } from './types';

export function ok(data: unknown = null) {
  return NextResponse.json({ code: 0, message: 'ok', data });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ code: 1, message, data: null }, { status });
}

// 返回 user 或抛出 Response（调用方用 try/catch 包裹整个 handler）
export function requireUser(): User {
  const user = currentUser();
  if (!user) throw fail('未登录或会话已过期', 401);
  return user;
}

export function requireRole(...roles: Role[]): User {
  const user = requireUser();
  if (!roles.includes(user.role)) throw fail('无权限执行该操作', 403);
  return user;
}

// 统一 handler 包装：捕获业务错误与权限 Response
export async function handler(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Response) return e;
    const msg = e instanceof Error ? e.message : String(e);
    return fail(msg, 400);
  }
}
