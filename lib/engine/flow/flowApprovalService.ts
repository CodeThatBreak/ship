import 'server-only';

import { db } from '../../db/app';
import { ConflictError } from '../../errors';
import { NODE_STATUS } from '../constants/nodeStatus';
import { TRIGGER_SOURCE } from '../runtime/triggers/constants/triggerSources';
import { EFFECT_LIFECYCLE } from '../runtime/effects/constants/effectLifecycles';
import { NodeRow } from '../../db/rows';
import { parseRow } from '@/lib/db/ormRowHelpers';
import { triggerAutoStarts } from '../runtime/flowFactory/utils/entryPositionStart';
import { EdgeAdvanceJournal } from '../runtime/jobs/edgeAdvanceJournal';
import { EDGE_ADVANCE_MODE } from '../runtime/jobs/constants/jobVocabulary';
import type { FlowCtx } from '../nodes/shared/runContext/types/flowContext';
import type { ApprovalHost } from './types/approvalHost';
import type { TriggerResult } from '../runtime/triggers/types/triggerGateway';

/**
 * FlowApprovalService — the user-approval paths carved out of the FlowEngine
 * facade (step 02): the generic node approval and the decision branch choice.
 * Every status write goes through the transition authority's declared table
 * via the host's keyed wrapper; releasing downstream nodes is the shared
 * attribution + advance block both paths funnel through.
 *
 * Must never: write node status outside the declared transitions, or carry
 * chain sequencing beyond what the template edges express (the chain lives in
 * `nodes/chains/sdlcChain.ts`).
 */
export class FlowApprovalService {
  constructor(
    private readonly host: ApprovalHost,
    /** the post-approval follow-on journal (T06): the after-approval intent
     *  is written ahead of its dispatch, so a crash between the approve
     *  transition and a completed follow-on is re-driven by the sweep */
    private readonly advances: EdgeAdvanceJournal = new EdgeAdvanceJournal()
  ) {}

  /**
   * Approve an `awaiting_approval` node — the ONE approval action for every
   * kind (node-trigger-approval-split plan §3.2; plan finalization and the
   * build's MR-create sequence are registered `afterApproval` effects the
   * dispatch consults here). Outgoing template edges activate on approval —
   * the same contract for every kind.
   */
  async approveNode(flowId: string, nodeKey: string): Promise<TriggerResult> {
    // the approve transition's from-set IS the fence (step 06): a node not
    // awaiting approval loses here with the typed skip event
    const approved = await this.host.transitionTrigger({
      flowId,
      nodeKey,
      source: TRIGGER_SOURCE.UI,
      key: 'approve',
    });
    if (!approved.started) return approved;
    // T06: the approve transition has landed — journal the follow-on intent
    // before dispatching it, so a crash from here to a completed dispatch
    // re-drives the sweep's raw after-approval dispatch instead of
    // stranding the approved node.
    await this.advances.run(flowId, nodeKey, EDGE_ADVANCE_MODE.AFTER_APPROVAL, TRIGGER_SOURCE.UI, () =>
      this.dispatchAfterApproval(flowId, nodeKey)
    );
    return approved;
  }

  /**
   * The raw after-approval follow-on (no journaling — {@link approveNode}
   * journals it, and the sweep handler re-drives this): the registered
   * effects consult the won approve (step 07, Invariant 8) — the
   * declarative wildcard dispatches the node's config-declared verbs and
   * claims the follow-on when one ran, advancing the edges itself.
   * Unclaimed (the default: no declared effects) releases downstream,
   * byte-for-byte the pre-wildcard behavior. Idempotent under replay: the
   * plan finalizer's artifact approval and the dedup-keyed MR creation
   * converge on a second run.
   */
  async dispatchAfterApproval(flowId: string, nodeKey: string): Promise<void> {
    if (
      await this.host.runEffect(EFFECT_LIFECYCLE.AFTER_APPROVAL, {
        flowId,
        nodeKey,
        defKey: (await this.host.defOf(flowId, nodeKey)).key,
        status: NODE_STATUS.APPROVED,
        output: null,
        source: TRIGGER_SOURCE.UI,
      })
    ) {
      return;
    }
    await this.releaseDownstream(flowId, nodeKey);
  }

  /**
   * Record a branch pick on a decision node awaiting its choice (§4.3 manual
   * source / approval-override): validates the labels against the node's
   * choices, marks the node approved with `{chosen, rationale}` output, and
   * activates the chosen outgoing edges (everything else resolves inactive).
   */
  async chooseNode(flowId: string, nodeKey: string, chosen: string[], rationale?: string): Promise<void> {
    const node = await this.nodeOf(flowId, nodeKey);
    if (node.status !== NODE_STATUS.AWAITING_APPROVAL) {
      throw new ConflictError(`${nodeKey} is not waiting for a branch choice`);
    }
    const def = await this.host.defOf(flowId, nodeKey);
    if (!('applyChoice' in def) || typeof (def as { applyChoice?: unknown }).applyChoice !== 'function') {
      throw new Error(`${nodeKey} is not a decision node`);
    }
    if (!Array.isArray(chosen) || !chosen.length) throw new Error('pick at least one branch');
    await (
      def as { applyChoice: (n: NodeRow, f: string, c: string[], r?: string, ctx?: FlowCtx) => Promise<void> }
    ).applyChoice(
      node,
      flowId,
      chosen.map(c => String(c)),
      rationale?.trim() || undefined,
      await this.host.ctx(flowId)
    );

    // release downstream exactly like a generic approval does
    await this.releaseDownstream(flowId, nodeKey);
  }

  private async nodeOf(flowId: string, nodeKey: string): Promise<NodeRow> {
    const row = await db.prisma.node.findFirst({ where: { flowId, nodeKey } });
    const node = row ? parseRow(NodeRow, row, `node ${nodeKey} for flow ${flowId}`) : null;
    if (!node) throw new ConflictError(`${nodeKey} not found in flow ${flowId}`);
    return node;
  }

  /**
   * Release the approved node's outgoing template edges. The run attribution
   * picks the first downstream node the engine will actually start (auto, or
   * a debounced-comments listener — the same predicate `entryPositionStart`
   * applies) — errors in the release fail that node, not the approval that
   * already landed.
   */
  private async releaseDownstream(flowId: string, nodeKey: string): Promise<void> {
    const g = await this.host.graph(flowId);
    const targets = g?.edges.filter(e => e.kind === 'next' && e.from === nodeKey) ?? [];
    const attribution =
      targets
        .map(e => e.to)
        .find(k => {
          const t = g?.byKey.get(k)?.trigger;
          return t ? triggerAutoStarts(t) : true;
        }) ?? nodeKey;
    // T06: journal the advance intent before the background dispatch — a
    // crash between the approval and the bg walk leaves the intent queued
    // for the sweep, not a stranded downstream.
    const jobId = await this.advances.intent(flowId, nodeKey, EDGE_ADVANCE_MODE.ADVANCE);
    this.host.bg(flowId, attribution, async () => {
      await this.advances.dispatch(jobId, () => this.host.advanceEdges(flowId, nodeKey));
    });
  }
}
