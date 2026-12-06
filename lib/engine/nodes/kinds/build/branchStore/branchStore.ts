import 'server-only';

import { db } from '../../../../../db/app';
import { BranchRow } from '../../../../../db/rows';
import { type BranchStatus } from '../../../../../db/constants/rowStatuses';
import type { QueryExecutor } from '../../../../../db/database';

/**
 * Store for per-flow branch facts: upserts, status/MR updates, and lookups
 * used by change-request creation and MR target resolution.
 */
export class BranchStore {
  /** Insert or update a branch row for a flow. Returns the row id. */
  async upsert(
    flowId: string,
    name: string,
    opts: {
      title?: string;
      status?: BranchStatus;
      mrUrl?: string;
      mrIid?: number;
      gitBranch?: string;
    } = {},
    tx?: QueryExecutor
  ): Promise<string> {
    const client = tx ?? db.prisma;
    const existing = await client.branch.findFirst({
      where: { flowId, name },
      select: { id: true },
    });
    if (existing) {
      const patch: Record<string, unknown> = {};
      if (opts.title !== undefined) patch.title = opts.title;
      if (opts.status !== undefined) patch.status = opts.status;
      if (opts.mrUrl !== undefined) patch.mrUrl = opts.mrUrl;
      if (opts.mrIid !== undefined) patch.mrIid = opts.mrIid;
      if (opts.gitBranch !== undefined) patch.gitBranch = opts.gitBranch;
      if (Object.keys(patch).length) {
        await client.branch.update({
          where: { id: existing.id },
          data: { ...patch, updatedAt: new Date() } as never,
        });
      }
      return existing.id;
    }
    const id = db.uid('br_');
    await client.branch.create({
      data: {
        id,
        flowId,
        name,
        gitBranch: opts.gitBranch ?? null,
        title: opts.title ?? name,
        status: opts.status ?? 'pending',
        mrUrl: opts.mrUrl ?? null,
        mrIid: opts.mrIid ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    return id;
  }

  /**
   * The branch fact row for a name — null when the flow has no such fact.
   * Unlike {@link gitBranch} it DISTINGUISHES "no row" from "row without
   * gitBranch", the distinction the build's shared branch-fact guard needs
   * (build-standalone-flows.md E2: both cases fail typed, the message names
   * the fact).
   */
  async find(flowId: string, name: string): Promise<{ gitBranch: string | null } | null> {
    const row = await db.prisma.branch.findFirst({
      where: { flowId, name },
      select: { gitBranch: true },
    });
    return row ?? null;
  }

  /** Persisted git ref for a branch fact (null before a run establishes it). */
  async gitBranch(flowId: string, branchName: string): Promise<string | null> {
    return (await this.find(flowId, branchName))?.gitBranch ?? null;
  }

  /**
   * The most recently updated branch row carrying an MR (the change_request
   * fact fallback) — null when no branch of the flow has an MR yet.
   */
  async latestWithMr(flowId: string): Promise<{ name: string; mrIid: number; gitBranch: string | null } | null> {
    const row = await db.prisma.branch.findFirst({
      where: { flowId, mrIid: { not: null } },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: { name: true, mrIid: true, gitBranch: true },
    });
    if (!row || row.mrIid === null) return null;
    return { name: row.name, mrIid: row.mrIid, gitBranch: row.gitBranch };
  }

  /** Get all branch rows for a flow, ordered. */
  async list(flowId: string, tx?: QueryExecutor): Promise<BranchRow[]> {
    const rows = await (tx ?? db.prisma).branch.findMany({
      where: { flowId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    const decoded: BranchRow[] = [];
    for (const raw of rows) {
      const result = BranchRow.safeParse(raw);
      if (result.success) decoded.push(result.data);
    }
    return decoded;
  }
}
