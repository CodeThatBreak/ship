import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { templateValidateBodySchema } from '@/lib/schemas/templateValidate';
import { NextResponse } from 'next/server';
import { templateStore } from '../../../../../lib/engine/templates/templateStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    if (!(await templateStore.flowTemplate(id))) {
      return NextResponse.json({ error: 'template not found' }, { status: 404 });
    }
    const body = await parseJson(req, templateValidateBodySchema);
    const problems = await templateStore.lintDraft(body);
    return NextResponse.json({ problems });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
