import "server-only";

import type { FlowRow } from "../../../db/rows";
import type { TransitionAuthority } from "../transitions/nodeTransitions";
import type { TransitionEvents } from "../transitions/transitionEvents";
import { hasLiveMrCreateJob } from "./utils/liveMrCreateJob";
import { isMrProducingNode } from "./utils/mrProducingNode";

/**
 * ApprovedHandler — the `approved` (build) row of the reconcile matrix
 * (Invariant 3): a build approved by the user whose MR never materialized
 * (creation crashed or was interrupted) is a reconciler-VISIBLE stuck state.
 * Today's fix is the declared revert — `mrHandback` back to
 * `awaiting_approval` with an event, so the user re-approves and the MR
 * creation runs again. Adopt/recreate of the interrupted MR lands with the
 * effect layer (step 07), which owns "what happens after approval".
 *
 * Scope guard: only MR-producing nodes (the SDLC build — `chainRole` BUILD).
 * Plan nodes and branch-choice nodes also rest in `approved` legitimately
 * while the flow continues; reverting those would break live flows.
 *
 * Must never: revert a node whose flow HAS an MR, revert while a live
 * `mr_create` job exists (step 06 task 5 — the journal owns the interrupted
 * creation; the re-claim's adopt path lands the MR), or treat a non-build
 * approved node as MR-less stuck state.
 */
export class ApprovedHandler {
  constructor(
    private readonly transitions: TransitionAuthority,
    private readonly events: TransitionEvents,
  ) {}

  async handle(flow: FlowRow, node: { nodeKey: string }): Promise<void> {
    if (!(await isMrProducingNode(flow.id, node.nodeKey))) return;
    if (flow.mrIid != null) return;
    // step 06 task 5: a live `mr_create` job owns this flow's MR creation —
    // the journal (its re-claim's adopt path), not this revert, finishes an
    // interrupted creation. Only a truly job-less approved build reverts.
    if (await hasLiveMrCreateJob(flow.id)) return;
    const applied = await this.transitions.apply(flow.id, node.nodeKey, "mrHandback");
    if (!applied) return;
    await this.events.error(
      flow.id,
      node.nodeKey,
      `${node.nodeKey} was approved but no MR exists (creation was interrupted) — reverted to awaiting approval; approve again to create the MR`,
    );
  }
}
