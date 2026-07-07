import { getDb } from '@/lib/db';
import { ok, handler, requireUser } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = (getDb().prepare('SELECT * FROM models').all() as any[]).map((r) => ({
      ...r,
      fields: JSON.parse(r.fields),
    }));
    return ok(rows);
  });
}
