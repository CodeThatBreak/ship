import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NotFoundError, toErrorResponse } from '@/lib/errors';
import { parseQuery } from '@/lib/http/parse';
import { engineParts } from '@/lib/composition/container';
import { SANDBOX_LOGS_MAX_TAIL } from '@/lib/engine/runtime/sandboxes/constants/sandboxLimits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SandboxQuery = z.object({
  tail: z.coerce.number().int().min(1).max(SANDBOX_LOGS_MAX_TAIL).default(SANDBOX_LOGS_MAX_TAIL),
});

/**
 * The verify panel's container-log drawer read (thin handler): resolve the
 * flow-scoped `nodeKey` → node row, then hand the tail to the
 * `SandboxManager.describeNode` — the row's status, base URL, and the
 * container's log tail (nulls when no container exists — the drawer's
 * expected empty state, never a 404 dance). No business logic here.
 */
export const GET = async (req: Request, { params }: { params: Promise<{ id: string; nodeKey: string }> }) => {
  try {
    const { id, nodeKey } = await params;
    const { tail } = parseQuery(new URL(req.url), SandboxQuery);
    const nodeId = await engineParts.nodeStore.idOf(id, nodeKey);
    if (nodeId == null) throw new NotFoundError('node', nodeKey);
    const sandbox = await engineParts.sandboxManager.describeNode(nodeId, tail);
    return NextResponse.json({ sandbox });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
