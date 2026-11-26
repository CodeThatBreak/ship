import "server-only";

import { db } from "../../../../db/app";
import { branchStore } from "../../kinds/build/branchStore";
import type { FlowCtx } from "../runContext/types/flowContext";
import type { NodeSupport } from "../nodeSupport";
import { nodeSupport } from "@/lib/composition/container";
import { gitHostRegistry } from "../../../ports/gitHost";
import type { GitHostResolver } from "../../../ports/gitHost/types/gitHostResolver";
import { NO_MERGE_REQUEST_YET, OPEN_CR_STATES, noOpenMrMessage } from "./constants/resolveErrors";

/**
 * MR iid + git branch for pipeline, review, resolve and MR creation.
 * Sources: the named branch fact's MR when one is targeted; otherwise the
 * flow MR, then the most recent branch fact with an MR (the change_request
 * fact fallback).
 *
 * A named branch fact without an MR adopts an open MR from the git host
 * (write-through into the fact + one flow-level lifecycle event); the
 * unnamed fallback chain stays DB-only — a foreign MR is never attached
 * implicitly (B4).
 */
export class MrTargetResolver {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly gitBranchOf = branchStore.gitBranch.bind(branchStore),
    private readonly latestBranchMrOf = branchStore.latestWithMr.bind(branchStore),
    private readonly hostFor: GitHostResolver = gitHostRegistry,
    private readonly upsert = branchStore.upsert.bind(branchStore),
  ) {}

  async resolve(
    ctx: FlowCtx,
    branchName?: string | null,
  ): Promise<{ mrIid: number; mrBranch: string | null }> {
    if (branchName) {
      return this.resolveNamedBranch(ctx, branchName);
    }
    return this.resolveFallback(ctx);
  }

  /**
   * Named branch fact: the DB fast path wins — a fact carrying an MR is
   * never re-adopted and the host is never contacted (A1). On a miss, the
   * host's open MRs are filtered, the default-branch target preferred, and
   * the chosen MR adopted into the fact via the write-through (A0/A2–A5).
   */
  private async resolveNamedBranch(
    ctx: FlowCtx,
    branchName: string,
  ): Promise<{ mrIid: number; mrBranch: string | null }> {
    const persisted = await this.gitBranchOf(ctx.flow.id, branchName);
    const mrIid = await this.support.branchMrIid(ctx.flow.id, branchName);
    if (mrIid) {
      return { mrIid, mrBranch: persisted ?? branchName };
    }
    const repoUrl = ctx.flow.repoUrl ?? "";
    const host = await this.hostFor.forRepo(repoUrl, ctx.flow.executionMode);
    const open = (await host.listChangeRequestsByBranch(repoUrl, persisted ?? branchName)).filter(
      (cr) => OPEN_CR_STATES.includes(cr.state),
    );
    if (!open.length) {
      throw new Error(noOpenMrMessage(branchName));
    }
    const targetBranch = ctx.repo?.defaultBranch ?? "main";
    const cr = open.find((candidate) => candidate.targetBranch === targetBranch) ?? open[0];
    await this.upsert(ctx.flow.id, branchName, {
      gitBranch: cr.sourceBranch,
      mrIid: cr.number,
      mrUrl: cr.webUrl,
      status: "done",
    });
    await db.emitEvent(
      ctx.flow.id,
      null,
      "lifecycle",
      `Change request adopted for branch ${branchName}: ${cr.webUrl}`,
    );
    return { mrIid: cr.number, mrBranch: cr.sourceBranch };
  }

  /** Unnamed fallback chain — DB-only, never contacts the host (B4). */
  private async resolveFallback(ctx: FlowCtx): Promise<{ mrIid: number; mrBranch: string | null }> {
    if (ctx.flow.mrIid) {
      return { mrIid: ctx.flow.mrIid, mrBranch: ctx.flow.mrBranch };
    }
    const latest = await this.latestBranchMrOf(ctx.flow.id);
    if (!latest) {
      throw new Error(NO_MERGE_REQUEST_YET);
    }
    return { mrIid: latest.mrIid, mrBranch: latest.gitBranch ?? latest.name };
  }
}
