import { NextRequest, NextResponse } from 'next/server';
import { login, sessionCookieName } from '@/lib/auth';
import { handler, fail } from '@/lib/api-helpers';

export async function POST(req: NextRequest) {
  return handler(async () => {
    const { username, password } = await req.json();
    if (!username || !password) return fail('请输入用户名和密码');
    const result = login(username, password);
    if (!result) return fail('用户名或密码错误', 401);
    const res = NextResponse.json({ code: 0, message: 'ok', data: result.user });
    res.cookies.set(sessionCookieName(), result.token, { httpOnly: true, sameSite: 'lax', path: '/' });
    return res;
  });
}
