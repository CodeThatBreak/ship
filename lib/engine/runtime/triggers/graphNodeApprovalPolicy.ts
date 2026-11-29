import "server-only";

import { parseNodeTrigger } from "../../templates/nodeTrigger";
import type { TemplateGraph } from "../../types/template";
import type { NodeApprovalPolicy } from "./nodeApprovalPolicy";

/**
 * The production `NodeApprovalPolicy`: reads the flow's normalized template
 * graph and answers with the node's canonical `waitForApproval` gate
 * (node-trigger-approval-split-plan §3.1). It upholds one invariant — the
 * decision comes ONLY from the trigger contract (`wait_for_approval: true`
 * holds; everything else does not) — and it
 * must never mutate state or add per-kind rules. A missing graph or an
 * unknown `nodeKey` answers `false` (fail-closed to "no hold"), matching
 * `declarativeHoldsForApproval`, which this policy replaces in Phase 2.
 */
export class GraphNodeApprovalPolicy implements NodeApprovalPolicy {
  constructor(
    private readonly graphs: {
      /** the flow's frozen template graph (null when the flow has none) */
      graphForFlow(flowId: string): Promise<TemplateGraph | null>;
    },
  ) {}

  async requiresApproval(flowId: string, nodeKey: string): Promise<boolean> {
    const graph = await this.graphs.graphForFlow(flowId);
    if (!graph) return false;
    const spec = graph.byKey.get(nodeKey);
    if (!spec?.trigger) return false;
    // normalize through the canonical parser — frozen snapshots may predate
    // the `waitForApproval` field and carry the legacy `type: "approval"`
    return parseNodeTrigger(spec.trigger).waitForApproval;
  }
}
