import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '../../../../../lib/db/app';
import { flowEngine } from '../../../../../lib/engine/flowEngine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ChatBody = z.object({
  nodeKey: z.string().min(1),
  content: z.string().trim().min(1),
  model: z.string().min(1).optional(),
  thread: z.string().trim().min(1).nullable(),
});

export const GET = async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    // listMessages is async (Prisma) — await it, otherwise JSON.stringify turns
    // the Promise into `{}` and the client's `messages ?? []` guard never fires
    return NextResponse.json({ messages: await db.listMessages(id) });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};

export const POST = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    const body = await parseJson(req, ChatBody);
    const result = await flowEngine.chats.sendChat(id, body.nodeKey, body.content, body.model, body.thread);
    // step 06 (Invariant 11): a turn that lost the claim answers 409 with the
    // typed code — the skip event is already on the flow's feed
    if (!result.started) {
      return NextResponse.json({ code: result.reason }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
