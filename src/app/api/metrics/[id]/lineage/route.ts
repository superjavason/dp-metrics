import { NextRequest } from 'next/server';
import { ok, handler, requireUser } from '@/lib/api-helpers';
import { buildLineage } from '@/lib/lineage';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return handler(() => {
    requireUser();
    return ok(buildLineage(Number(params.id)));
  });
}
