import "server-only";

/**
 * The §6A engine-push contracts (the design doc's "engine push + repair
 * turns" concern) between the finisher, the def's pre-run flush, and the
 * `BranchPusher` collaborator. Behavior lives in `branchPusher.ts` — these
 * are the shared shapes only.
 */
import type { mcpSourcesOf } from "../../../../templates/nodeConfig";

/** Push params + the classified result (the §6A push seam every caller shares). */
export type BranchPushParams = {
  nodeId: string;
  repoUrl: string;
  mrBranch: string | null;
  worktree: string | null;
  model: string | null;
  settingSources: ReturnType<typeof mcpSourcesOf>;
  label: string;
  /** repairable rejections spend ONE bounded fix turn only when true (the flush passes false, F-R10) */
  repair: boolean;
};

export type BranchPushResult = {
  pushed: boolean;
  /** the degrade copy when not pushed (rides the run's push story) */
  reason: string | null;
  /** the exhausted-repair copy (F-R6/R8) — the caller publishes a FAILED outcome carrying it */
  terminalReason: string | null;
};
