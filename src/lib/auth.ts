import { cookies } from 'next/headers';
import { randomBytes } from 'crypto';
import { getDb } from './db';
import type { User } from './types';

const COOKIE_NAME = 'dp_session';

export function login(username: string, password: string): { token: string; user: User } | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE username = ? AND password = ?').get(username, password) as any;
  if (!row) return null;
  const token = randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, row.id, new Date().toISOString());
  return { token, user: { id: row.id, username: row.username, name: row.name, role: row.role } };
}

export function logout(token: string) {
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function getUserByToken(token: string | undefined): User | null {
  if (!token) return null;
  const row = getDb()
    .prepare('SELECT u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
    .get(token) as any;
  return row || null;
}

// 在 Route Handler 中获取当前用户
export function currentUser(): User | null {
  const token = cookies().get(COOKIE_NAME)?.value;
  return getUserByToken(token);
}

export function sessionCookieName(): string {
  return COOKIE_NAME;
}

// 是否有权查看指标（受限指标需 admin/owner 角色或已授权）
export function canViewMetric(user: User, metric: { id: number; visibility: string }): boolean {
  if (metric.visibility === 'public') return true;
  if (user.role === 'admin' || user.role === 'developer') return true;
  const row = getDb().prepare('SELECT 1 FROM permissions WHERE user_id = ? AND metric_id = ?').get(user.id, metric.id);
  return !!row;
}
