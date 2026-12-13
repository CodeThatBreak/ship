import 'server-only';

import { EventRow } from '../rows';
import type { Database, QueryExecutor } from '../database';
import type { EventMeta } from '../types/eventMeta';
import { moduleLogger } from '../../logging/logger';

const logger = moduleLogger('rows');

/** Append-only event log (drives the live activity feed + polling). */
export class EventStore {
  constructor(private readonly db: Database) {}

  async listEvents(flowId: string, after: string, limit: number) {
    const rows = await this.db.prisma.event.findMany({
      where: { flowId, id: { gt: after } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    const decoded: EventRow[] = [];
    for (const raw of rows) {
      const result = EventRow.safeParse(raw);
      if (result.success) decoded.push(result.data);
      else logger.error({ rowId: raw.id, issues: result.error.issues }, 'skipping undecodable row');
    }
    return decoded;
  }

  async listEventsTail(flowId: string, limit: number) {
    const rows = await this.db.prisma.event.findMany({
      where: { flowId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    const decoded: EventRow[] = [];
    for (const raw of rows) {
      const result = EventRow.safeParse(raw);
      if (result.success) decoded.push(result.data);
      else logger.error({ rowId: raw.id, issues: result.error.issues }, 'skipping undecodable row');
    }
    return decoded.reverse();
  }

  async emitEvent(
    flowId: string,
    nodeId: string | null,
    type: string,
    message: string,
    data?: Record<string, unknown>,
    tx?: QueryExecutor,
    meta?: EventMeta
  ): Promise<void> {
    await (tx ?? this.db.prisma).event.create({
      data: {
        id: this.db.uid('ev_'),
        flowId,
        nodeId,
        type,
        message,
        data: (data ?? null) as never,
        createdAt: new Date(),
        code: meta?.code,
        correlationId: meta?.correlationId,
        attemptId: meta?.attemptId,
        activityGroup: meta?.activityGroup,
      },
    });
  }
}
