import 'server-only';

import { nodeSupport } from '@/lib/composition/container';
import type { NodeSupport } from '../../shared/nodeSupport';

/**
 * PlanFinalizer — the plan kind's post-success finalization
 * (node-trigger-approval-split plan §4.1): mark the latest plan artifact
 * approved, then release the template edges. Registered for BOTH
 * `afterSuccess` (approval off — the publish finalizes on its own) and
 * `afterApproval` (the generic approve won) lifecycles by
 * `sdlcEffects.ts`, replacing the deleted `approve_plan` action's
 * artifact-marking work.
 *
 * Invariants: the artifact acceptance lands BEFORE the edge release (the
 * downstream build reads the approved plan); a missing plan artifact is a
 * loud error, never a silent release; the edge release is fire-and-forget
 * (BgRunner) — the approval action must never run the downstream stage
 * inline (the pre-split `approve_plan` released downstream the same way).
 * Must never: write node status (the transition authority owns it) or mark a
 * non-latest version approved.
 */
export class PlanFinalizer {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly host: {
      bg(flowId: string, nodeKey: string | null, fn: () => Promise<void>, attemptId?: string | null): void;
      advanceFrom(flowId: string, planKey: string): Promise<void>;
    }
  ) {}

  async finalize(flowId: string, planKey: string): Promise<void> {
    // the plan artifact must exist before anything is written — a missing
    // plan is a loud error, not a finalization
    const plan = await this.support.latestArtifact(flowId, 'plan');
    if (!plan) throw new Error('no plan to finalize');
    await this.support.approveArtifact(plan.id);
    // The plan → build handoff is materialized by the build node's
    // triggerRuns and activated by the template edge evaluation in the
    // background release.
    this.host.bg(flowId, planKey, () => this.host.advanceFrom(flowId, planKey));
  }
}
