import 'server-only';

import { Prisma } from '@prisma/client';
import { db } from '../../../../../db/app';
import { CommentRow } from '../../../../../db/rows';
import { COMMENT_STATUS, RESOLVED_BY_AGENT } from '../../../../constants/vocabulary';
import type { HostNote } from '../../../../ports/gitHost';
import { parseRows } from '@/lib/db/ormRowHelpers';

/**
 * The comment-row read/write helpers behind `NodeSupport`'s comment section
 * (nodeSupport.ts shrink-only — the engine class-size gate, §12). The class
 * methods delegate; the deterministic ordering, the resolved-marker
 * semantics, and the ingest-race guard live here next to the rows they
 * govern.
 */

/** Comment rows in deterministic (created_at, id) order (G12), narrowed through the shared mapper. */
export const commentRows = async (where: Prisma.CommentWhereInput): Promise<CommentRow[]> => {
  const found = await db.prisma.comment.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return parseRows(CommentRow, found, 'comments');
};

/**
 * Mark several comment rows resolved-by-agent in one statement (G9) —
 * multi-note threads store one row per note, so every row of a resolved
 * discussion is closed together behind a single per-discussion host call.
 * No-op for an empty id list.
 */
export const resolveComments = async (ids: readonly string[]): Promise<void> => {
  if (ids.length === 0) return;
  await db.prisma.comment.updateMany({
    where: { id: { in: [...ids] } },
    data: {
      status: COMMENT_STATUS.RESOLVED,
      resolvedBy: RESOLVED_BY_AGENT,
      updatedAt: new Date(),
    },
  });
};

/**
 * Insert the agent's just-posted thread reply as a local comment row (G10):
 * `resolved` + `resolved_by='agent'` keeps the `commentStore.ingest` guard
 * from re-opening it when the poller/webhook later deliver the same note,
 * and `presentComments` reads the row as the "already replied" marker.
 * Skips when a poll raced us and already ingested the host-prefixed note id.
 */
export const recordAgentReply = async (params: {
  flowId: string;
  mrIid: number | null;
  discussionId: string;
  body: string;
  note: HostNote;
}): Promise<void> => {
  const existing = await db.prisma.comment.findUnique({ where: { id: params.note.id }, select: { id: true } });
  if (existing) return;
  // The upsert's no-op update branch carries the old ON CONFLICT DO NOTHING
  // semantics: an ingest that raced the read above keeps its row untouched.
  await db.prisma.comment.upsert({
    where: { id: params.note.id },
    create: {
      id: params.note.id,
      flowId: params.flowId,
      mrIid: params.mrIid,
      discussionId: params.discussionId,
      author: params.note.author,
      body: params.body,
      filePath: null,
      line: null,
      status: COMMENT_STATUS.RESOLVED,
      resolvedBy: RESOLVED_BY_AGENT,
      raw: null,
      createdAt: params.note.createdAt,
      updatedAt: new Date(),
    },
    update: {},
  });
};
