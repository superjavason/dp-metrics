import { getDb } from '@/lib/db';
import { ok, handler, requireUser } from '@/lib/api-helpers';

export async function GET() {
  return handler(() => {
    requireUser();
    const rows = getDb()
      .prepare(
        'SELECT rec.*, m.name AS metric_name, m.unit, r.name AS rule_name FROM alert_records rec JOIN metrics m ON m.id = rec.metric_id JOIN alert_rules r ON r.id = rec.rule_id ORDER BY rec.id DESC LIMIT 200'
      )
      .all();
    return ok(rows);
  });
}
