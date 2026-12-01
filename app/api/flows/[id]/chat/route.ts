import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CHAT_TURNS } from '@/constants/chat';
import { db } from '../../../../../lib/db/app';
import { flowEngine } from '../../../../../lib/engine/flowEngine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ChatBody = z.object({
  nodeKey: z.string().min(1),
  content: z.string().trim().min(1),
  model: z.string().min(1).optional(),
  thread: z.string().trim().min(1).nullable(),
  /** the turn kind: `refine` (default) re-runs the node under its output
   *  contract; `ask` is a read-only question that never touches node state */
  turn: z.enum(CHAT_TURNS).default('refine'),
});

export const GET = async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  // listMessages is async (Prisma) — await it, otherwise JSON.stringify turns
  // the Promise into `{}` and the client's `messages ?? []` guard never fires
  return NextResponse.json({ messages: await db.listMessages(id) });
};

export const POST = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await params;
    const body = await parseJson(req, ChatBody);
    const result = await flowEngine.chats.sendChat(id, {
      nodeKey: body.nodeKey,
      content: body.content,
      model: body.model,
      thread: body.thread,
      turn: body.turn,
    });
    // step 06 (Invariant 11): a refine turn that lost the claim answers 409
    // with the typed code — the skip event is already on the flow's feed. An
    // ask never claims, so it always started.
    if (!result.started) {
      return NextResponse.json({ code: result.reason }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
