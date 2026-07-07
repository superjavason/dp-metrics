import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { logout, sessionCookieName } from '@/lib/auth';

export async function POST(_req: NextRequest) {
  const token = cookies().get(sessionCookieName())?.value;
  if (token) logout(token);
  const res = NextResponse.json({ code: 0, message: 'ok', data: null });
  res.cookies.delete(sessionCookieName());
  return res;
}
