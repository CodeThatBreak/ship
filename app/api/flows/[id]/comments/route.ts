import { NextResponse } from 'next/server';
import { commentService } from '@/lib/comments/commentService';
import { toErrorResponse } from '@/lib/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    return NextResponse.json({ comments: await commentService.listForFlow(id) });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
