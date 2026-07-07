import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, fail, handler, requireUser } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    const user = requireUser();
    const rows = getDb()
      .prepare('SELECT m.* FROM favorites f JOIN metrics m ON m.id = f.metric_id WHERE f.user_id = ?')
      .all(user.id);
    return ok(rows);
  });
}

// 收藏/取消收藏
export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = requireUser();
    const { metric_id } = await req.json();
    if (!metric_id) return fail('metric_id 不能为空');
    const db = getDb();
    const exists = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND metric_id = ?').get(user.id, metric_id);
    if (exists) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND metric_id = ?').run(user.id, metric_id);
      return ok({ favorite: false });
    }
    db.prepare('INSERT INTO favorites (user_id, metric_id) VALUES (?, ?)').run(user.id, metric_id);
    return ok({ favorite: true });
  });
}
