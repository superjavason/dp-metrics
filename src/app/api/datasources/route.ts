import { getDb } from '@/lib/db';
import { ok, handler, requireUser } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb().prepare('SELECT * FROM datasources').all() as any[];
    const models = getDb().prepare('SELECT datasource_id, COUNT(*) AS c FROM models GROUP BY datasource_id').all() as any[];
    const data = rows.map((r) => ({ ...r, model_count: models.find((m) => m.datasource_id === r.id)?.c || 0 }));
    return ok(data);
  });
}
