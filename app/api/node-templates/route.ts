import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { nodeTemplateCreateBodySchema } from '@/lib/schemas/nodeTemplate';
import { NextResponse } from 'next/server';
import { templateStore } from '../../../lib/engine/templates/templateStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The node-type catalog (built-ins + declarative), for the builder palette. */
export const GET = async (req: Request) => {
  try {
    const templateId = new URL(req.url).searchParams.get('templateId') ?? undefined;
    const payload = await templateStore.paletteCatalog(templateId);
    return NextResponse.json(payload);
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};

/** Create a declarative node template (Phase 2: kind=agent). */
export const POST = async (req: Request) => {
  try {
    const body = await parseJson(req, nodeTemplateCreateBodySchema);
    const nt = await templateStore.createNodeTemplateFromRequest(body);
    return NextResponse.json({ nodeTemplate: templateStore.toNodeCatalogRow(nt) });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
