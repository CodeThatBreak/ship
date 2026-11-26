import "server-only";

import { branchStore } from "../../kinds/build/branchStore";
import type { FlowCtx } from "../runContext/types/flowContext";
import type { NodeSupport } from "../nodeSupport";
import { nodeSupport } from "@/lib/composition/container";

/**
 * MR iid + git branch for pipeline, review, resolve and MR creation.
 * Sources: the named branch fact's MR when one is targeted; otherwise the
 * flow MR, then the most recent branch fact with an MR (the change_request
 * fact fallback).
 */
export class MrTargetResolver {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly gitBranchOf = branchStore.gitBranch.bind(branchStore),
    private readonly latestBranchMrOf = branchStore.latestWithMr.bind(branchStore),
  ) {}

  async resolve(
    ctx: FlowCtx,
    branchName?: string | null,
  ): Promise<{ mrIid: number; mrBranch: string | null }> {
    if (branchName) {
      const mrIid = await this.support.branchMrIid(ctx.flow.id, branchName);
      if (!mrIid) {
        throw new Error(
          `no merge request for branch ${branchName} — create it first`,
        );
      }
      const persisted = await this.gitBranchOf(ctx.flow.id, branchName);
      const mrBranch = persisted ?? branchName;
      return { mrIid, mrBranch };
    }
    if (ctx.flow.mrIid) {
      return { mrIid: ctx.flow.mrIid, mrBranch: ctx.flow.mrBranch };
    }
    const latest = await this.latestBranchMrOf(ctx.flow.id);
    if (!latest) {
      throw new Error(
        "no merge request yet — approve the build to create one first",
      );
    }
    const mrBranch = latest.gitBranch ?? latest.name;
    return { mrIid: latest.mrIid, mrBranch };
  }
}

