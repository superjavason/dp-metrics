import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, handler, requireUser } from '@/lib/api-helpers';

// 内置 Mock 智能表格 Webhook：接收推送数据并入库，供端到端演示推送闭环
export async function POST(req: NextRequest) {
  const payload = await req.text();
  getDb().prepare('INSERT INTO mock_webhook_inbox (received_at, payload) VALUES (?, ?)').run(new Date().toISOString(), payload);
  return NextResponse.json({ code: 0, message: 'ok' });
}

// 查看已接收的推送数据
export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb().prepare('SELECT * FROM mock_webhook_inbox ORDER BY id DESC LIMIT 50').all() as any[];
    return ok(rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) })));
  });
}
