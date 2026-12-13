import 'server-only';

import { z } from 'zod';
import { db } from '../db/app';
import { parseRow } from '../db/ormRowHelpers';
import { CommentRawPayload } from '../db/rows';
import { RowDecodeError } from '../db/rowDecodeError';

export type ApiComment = {
  id: string;
  threadId: string | null;
  author: string | null;
  body: string;
  path: string | null;
  line: number | null;
  status: string;
  resolvable: boolean;
  resolved: boolean;
  createdAt: string;
};

const COMMENT_RESOLVED = 'resolved';

/**
 * Decode a comment row's persisted `raw` host payload. `null` raw is the
 * legitimate agent-reply shape (`recordAgentReply` writes no host payload) —
 * those rows render from their columns. A non-null raw that is not valid
 * JSON matching {@link CommentRawPayload} is corruption: fail loudly with
 * a `RowDecodeError` instead of silently rendering fallback fields.
 */
const decodeCommentRaw = (row: { id: string; raw: string | null }): CommentRawPayload | null => {
  if (row.raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(row.raw);
  } catch (e: unknown) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new RowDecodeError(
      'comments.raw',
      row.id,
      new z.ZodError([{ code: 'custom', path: [], message: `raw is not valid JSON: ${detail}` }])
    );
  }
  return parseRow(CommentRawPayload, value, 'comments.raw');
};

export class CommentService {
  async listForFlow(flowId: string): Promise<ApiComment[]> {
    const comments = await db.prisma.comment.findMany({
      where: { flowId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        discussionId: true,
        author: true,
        body: true,
        filePath: true,
        line: true,
        status: true,
        raw: true,
        createdAt: true,
      },
    });
    return comments.map((c): ApiComment => {
      const parsed = decodeCommentRaw(c);
      if (parsed === null) {
        // agent-reply rows: no host payload, render from the row's columns.
        // Both writers always set a body — a body-less row is corruption.
        if (c.body === null) {
          throw new RowDecodeError(
            'comments',
            c.id,
            new z.ZodError([
              { code: 'custom', path: ['body'], message: 'comment row has no body and no raw payload' },
            ])
          );
        }
        return {
          id: c.id,
          threadId: c.discussionId,
          author: c.author,
          body: c.body,
          path: c.filePath,
          line: c.line,
          status: c.status,
          resolvable: true,
          resolved: c.status === COMMENT_RESOLVED,
          createdAt: c.createdAt.toISOString(),
        };
      }
      return {
        id: c.id,
        threadId: c.discussionId,
        author: c.author,
        body: parsed.body,
        path: parsed.path ?? null,
        line: parsed.line ?? null,
        status: c.status,
        resolvable: parsed.resolvable,
        // null means the host thread was not resolvable — render as unresolved
        resolved: parsed.resolved ?? false,
        createdAt: parsed.createdAt,
      };
    });
  }
}

/** Shared comments service (stateless — decision Q9, plain module const). */
export const commentService = new CommentService();
