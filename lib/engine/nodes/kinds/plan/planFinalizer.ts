import 'server-only';

import { nodeSupport } from '@/lib/composition/container';
import type { NodeSupport } from '../../shared/nodeSupport';
import { EdgeAdvanceJournal } from '../../../runtime/jobs/edgeAdvanceJournal';
import { EDGE_ADVANCE_MODE } from '../../../runtime/jobs/constants/jobVocabulary';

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
 * loud error, never a silent release; the edge release runs in the
 * background (BgRunner) — the approval action must never run the
 * downstream stage inline (the pre-split `approve_plan` released
 * downstream the same way). The release intent is journaled write-ahead
 * (T06) BEFORE the background dispatch is registered: a crash between the
 * artifact approval and the dispatch leaves a queued `edge_advance` job
 * the sweep re-drives, instead of stranding the chain on an approved plan
 * whose downstream never started. Must never: write node status (the
 * transition authority owns it) or mark a non-latest version approved.
 */
export class PlanFinalizer {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly host: {
      bg(flowId: string, nodeKey: string | null, fn: () => Promise<void>, attemptId?: string | null): void;
      advanceFrom(flowId: string, planKey: string): Promise<void>;
      /** the raw (unjournaled) edge walk the journaled dispatch runs */
      advanceEdges(flowId: string, planKey: string): Promise<void>;
    },
    private readonly advances: EdgeAdvanceJournal = new EdgeAdvanceJournal()
  ) {}

  async finalize(flowId: string, planKey: string): Promise<void> {
    // the plan artifact must exist before anything is written — a missing
    // plan is a loud error, not a finalization
    const planNode = await this.support.nodeByKey(flowId, planKey);
    const plan = await this.support.latestArtifact(flowId, 'plan', { nodeId: planNode.id });
    if (!plan) throw new Error('no plan to finalize');
    await this.support.approveArtifact(plan.id);
    // The plan → build handoff is materialized by the build node's
    // triggerRuns and activated by the template edge evaluation in the
    // background release. T06: persist the release intent first — the
    // journal row survives a crash that the in-memory bg dispatch would
    // not, and the sweep re-drives the raw walk from it.
    const jobId = await this.advances.intent(flowId, planKey, EDGE_ADVANCE_MODE.ADVANCE);
    this.host.bg(flowId, planKey, async () => {
      await this.advances.dispatch(jobId, () => this.host.advanceEdges(flowId, planKey));
    });
  }
}
