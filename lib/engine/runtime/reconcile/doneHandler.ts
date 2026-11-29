import "server-only";

import type { FlowRow } from "../../../db/rows";
import type { NodeApprovalPolicy } from "../triggers/nodeApprovalPolicy";
import type { TransitionAuthority } from "../transitions/nodeTransitions";
import type { TransitionEvents } from "../transitions/transitionEvents";
import { hasLiveMrCreateJob } from "./utils/liveMrCreateJob";
import { isMrProducingNode } from "./utils/mrProducingNode";

/**
 * DoneHandler — the `done` (build) row of the reconcile matrix
 * (node-trigger-approval-split plan §4.3): a gate-off build resting on its
 * success terminal whose flow-level MR never materialized is a reconciler-
 * VISIBLE failure — automatic creation was interrupted or exhausted its
 * budget without ever being recorded on the node. The declared `mrFail`
 * revert moves it to `failed` with a typed event, so the Retry button — not
 * an approval prompt — is the recovery affordance. While an `mr_create` job
 * could still re-claim, the journal owns the outcome: only a truly job-less,
 * MR-less, approval-off, MR-producing build reverts.
 *
 * Recency guard: the walk between `publishOutcome` (the `done` write) and
 * the afterSuccess effect's background enqueue is sub-second, but a slow
 * `bg` dispatch could race the reconciler pass — a freshly-settled node is
 * skipped for one window, and the next pass sees either the live job (the
 * journal guard) or the recorded failure.
 *
 * Scope guard: only MR-producing nodes (the SDLC build — `chainRole` BUILD)
 * with the approval gate OFF (the same central policy `applyOutcome`
 * consults); every other kind's `done` is a legitimate resting terminal.
 *
 * Must never: revert a node whose flow HAS an MR, revert while a live
 * `mr_create` job exists, revert inside the recency window, or treat a
 * gate-on or non-build `done` as an MR-less failure.
 */
export class DoneHandler {
  constructor(
    private readonly transitions: TransitionAuthority,
    private readonly events: TransitionEvents,
    private readonly approvalPolicy: NodeApprovalPolicy,
  ) {}

  async handle(
    flow: FlowRow,
    node: { nodeKey: string; recentlySettled: boolean },
  ): Promise<void> {
    if (node.recentlySettled) return;
    if (!(await isMrProducingNode(flow.id, node.nodeKey))) return;
    // the automatic path is the gate-off publish; a gate-on build resting
    // `done` is not this matrix's failure to declare
    if (await this.approvalPolicy.requiresApproval(flow.id, node.nodeKey)) return;
    if (flow.mrIid != null) return;
    if (await hasLiveMrCreateJob(flow.id)) return;
    const applied = await this.transitions.apply(flow.id, node.nodeKey, "mrFail");
    if (!applied) return;
    await this.events.error(
      flow.id,
      node.nodeKey,
      `${node.nodeKey} finished but no MR exists (automatic creation was interrupted) — reverted to failed; retry it to create the MR`,
    );
  }
}
