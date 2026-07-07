import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, handler, requireRole } from '@/lib/api-helpers';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handler(async () => {
    requireRole('admin', 'developer');
    const { enabled } = await req.json();
    getDb().prepare('UPDATE alert_rules SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, Number(params.id));
    return ok();
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    getDb().prepare('DELETE FROM alert_rules WHERE id = ?').run(Number(params.id));
    return ok();
  });
}
