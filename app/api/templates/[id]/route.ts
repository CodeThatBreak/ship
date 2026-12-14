import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { templatePatchBodySchema } from '@/lib/schemas/templatePatch';
import { NextResponse } from 'next/server';
import { templateStore } from '../../../../lib/engine/templates/templateStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const notFound = () => NextResponse.json({ error: 'template not found' }, { status: 404 });

/** The full editor payload: template meta + node instances + edges. */
export const GET = async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    // the single mapping source is TemplateStore.editorPayload (the SSR boot
    // hydrates the same shape — loaders/templates)
    const payload = await templateStore.editorPayload(id);
    if (!payload) return notFound();
    return NextResponse.json(payload);
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};

/** Meta patch; node/edge arrays replace the whole graph (the editor draft). */
export const PATCH = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    const body = await parseJson(req, templatePatchBodySchema);
    // positions-only drag sync (Phase 5): display metadata, no graph rewrite
    if (body.positions && body.nodes === undefined && body.edges === undefined) {
      await templateStore.updatePositions(id, body.positions);
      return NextResponse.json({ ok: true });
    }
    await templateStore.saveWithDrafts(id, body);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};

export const DELETE = async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    await templateStore.delete(id);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
