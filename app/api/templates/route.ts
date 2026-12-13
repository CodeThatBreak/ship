import { NextResponse } from 'next/server';
import { z } from 'zod';
import { templateStore } from '../../../lib/engine/templates/templateStore';
import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const createTemplateBody = z.object({
  // a blank/whitespace-only name is invalid input, not "use the default" —
  // omit the field entirely for the gallery's unnamed blank template
  name: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
});

/** The template gallery. */
export async function GET() {
  try {
    return NextResponse.json({ templates: await templateStore.list() });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
}

/** Create a blank template — every template starts with a Start node (the flow
 *  entry: it carries the branch trigger and finishes immediately); nodes and
 *  edges are shaped in the editor. */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, createTemplateBody);
    const id = await templateStore.create({
      name: body.name,
      description: body.description ?? null,
      nodes: [
        {
          key: 'start',
          nodeTemplateId: 'nt_start',
          trigger: { type: 'auto' },
          joinMode: 'all',
          config: {},
          inputMap: {},
        },
      ],
      edges: [],
    });
    return NextResponse.json({ id });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
}
