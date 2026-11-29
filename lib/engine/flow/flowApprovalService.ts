import "server-only";

import { db } from "../../db/app";
import { ConflictError } from "../../errors";
import { NODE_STATUS } from "../constants/nodeStatus";
import { TRIGGER_SOURCE } from "../runtime/triggers/constants/triggerSources";
import { EFFECT_LIFECYCLE } from "../runtime/effects/constants/effectLifecycles";
import { NodeRow } from "../../db/rows";
import { parseRow } from "@/lib/db/ormRowHelpers";
import { triggerAutoStarts } from "../runtime/flowFactory/utils/entryPositionStart";
import type { FlowCtx } from "../nodes/shared/nodeSharedExports";
import type { ApprovalHost } from "./types/approvalHost";
import type { TriggerResult } from "../runtime/triggers/types/triggerGateway";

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
  constructor(private readonly host: ApprovalHost) {}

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
    // the registered effects consult the won approve (step 07, Invariant 8):
    // the declarative wildcard dispatches the node's config-declared verbs
    // and claims the follow-on when one ran — it advances the edges itself.
    // Unclaimed (the default: no declared effects) releases downstream here,
    // byte-for-byte the pre-wildcard behavior.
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
      return approved;
    }
    await this.releaseDownstream(flowId, nodeKey);
    return approved;
  }

  /**
   * Record a branch pick on a decision node awaiting its choice (§4.3 manual
   * source / approval-override): validates the labels against the node's
   * choices, marks the node approved with `{chosen, rationale}` output, and
   * activates the chosen outgoing edges (everything else resolves inactive).
   */
  async chooseNode(flowId: string, nodeKey: string, chosen: string[], rationale?: string): Promise<void> {
    const node = await this.nodeOf(flowId, nodeKey);
    if (node.status !== 'awaiting_approval') {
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
    this.host.bg(flowId, attribution, async () => {
      await this.host.advanceFrom(flowId, nodeKey);
    });
  }
}
