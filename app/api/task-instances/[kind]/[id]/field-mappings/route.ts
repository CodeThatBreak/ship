import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/errors';
import { taskRegistry } from '@/lib/engine/tasks/registry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET one task instance's stored field-mapping rules
 * (docs/canonical-task-fields-plan.md) — `mappings: null` means the instance
 * has no user rules and resolves through the provider defaults only.
 */
export const GET = async (_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => {
  const { kind, id } = await params;
  const provider = taskRegistry.maybe(kind);
  const store = provider?.instanceStore();
  if (!provider || !store) return NextResponse.json({ error: `unknown task provider: ${kind}` }, { status: 404 });
  if (typeof store.getFieldMappings !== 'function') {
    return NextResponse.json({ error: `task provider ${kind} does not support field mappings` }, { status: 400 });
  }
  try {
    const exists = (await store.instances()).some(instance => instance.id === id);
    if (!exists) return NextResponse.json({ error: `task instance not found: ${id}` }, { status: 404 });
    const mappings = await store.getFieldMappings(id);
    return NextResponse.json({ mappings });
  } catch (err: unknown) {
    return toErrorResponse(err);
  }
};
