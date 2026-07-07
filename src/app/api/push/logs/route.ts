import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, handler, requireUser } from '@/lib/api-helpers';

// 推送历史（F6.1.7）
export async function GET(req: NextRequest) {
  return handler(() => {
    requireUser();
    const configId = req.nextUrl.searchParams.get('config_id');
    const sql = `SELECT l.*, c.name AS config_name FROM push_logs l JOIN push_configs c ON c.id = l.config_id ${
      configId ? 'WHERE l.config_id = ?' : ''
    } ORDER BY l.id DESC LIMIT 100`;
    const rows = configId ? getDb().prepare(sql).all(Number(configId)) : getDb().prepare(sql).all();
    return ok(rows);
  });
}
