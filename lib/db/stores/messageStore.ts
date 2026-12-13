import 'server-only';

import { clampMessageLimit } from '../constants/messageLimits';
import { MessageRow } from '../rows';
import type { Database } from '../database';
import { moduleLogger } from '../../logging/logger';

const logger = moduleLogger('rows');

/** Chat thread between the developer and the node agents. */
export class MessageStore {
  constructor(private readonly db: Database) {}

  async addMessage(
    flowId: string,
    nodeKey: string | null,
    role: 'user' | 'assistant',
    content: string,
    thread?: string | null
  ): Promise<void> {
    await this.db.prisma.message.create({
      data: {
        id: this.db.uid('msg_'),
        flowId,
        nodeKey,
        thread: thread ?? null,
        role: role as never,
        content,
        createdAt: new Date(),
      },
    });
  }

  /**
   * Bounded thread read (T24): the most recent `limit` messages (default
   * `MESSAGE_LIST_LIMITS.DEFAULT_LIMIT`, clamped) in chronological order —
   * fetched newest-first so the cap keeps the tail of the thread, then
   * reversed back to ascending.
   */
  async listMessages(flowId: string, limit?: number) {
    const rows = await this.db.prisma.message.findMany({
      where: { flowId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: clampMessageLimit(limit),
    });
    rows.reverse();
    const decoded: MessageRow[] = [];
    for (const raw of rows) {
      const result = MessageRow.safeParse(raw);
      if (result.success) decoded.push(result.data);
      else logger.error({ rowId: raw.id, issues: result.error.issues }, 'skipping undecodable row');
    }
    return decoded;
  }
}
