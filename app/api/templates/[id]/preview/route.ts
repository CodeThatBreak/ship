import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { templatePreviewService } from '@/lib/engine/templates/templatePreviewService';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const previewBodySchema = z.object({
  expr: z.string().optional(),
  scope: z.enum(['context', 'response', 'delivery']).optional(),
});

export const POST = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    if (!(await templatePreviewService.assertTemplateExists(id))) {
      return NextResponse.json({ error: 'template not found' }, { status: 404 });
    }
    const body = await parseJson(req, previewBodySchema);
    const expr = body.expr ?? '';
    const scope = body.scope ?? 'context';
    const result = await templatePreviewService.evaluate(id, { expr, scope });
    return NextResponse.json(result);
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
