import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ok, handler, requireRole } from '@/lib/api-helpers';

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireRole('admin', 'developer');
    getDb().prepare('DELETE FROM api_keys WHERE id = ?').run(Number(params.id));
    return ok();
  });
}
