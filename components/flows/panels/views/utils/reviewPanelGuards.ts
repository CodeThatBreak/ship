/**
 * The review panel's pure derived decisions (H2/H3/H4):
 * which affordances the flow actually supports — computed from the panel
 * payload the read model already ships (`flow.mrIid`, the branch-fact rows,
 * the node list), so the footer and the comment inbox stop assuming the
 * SDLC chain around the review node.
 */
import type { FlowData } from "@/types/flow";

/** The resolve node's builtin def key (the panel factory's `PANEL_BY_TYPE` key). */
export const RESOLVE_NODE_TYPE = "resolve";

/**
 * The flow has any MR the review can target: the flow-level MR **or** any
 * adopted branch fact carrying one (H2/H3 — the inbox polls for a flow whose
 * only MR is an adopted branch fact).
 */
export const hasMrCoverage = (flow: FlowData): boolean =>
  flow.mrIid !== undefined ||
  (flow.branches ?? []).some((b) => b.mrIid !== undefined);

/**
 * The flow's graph actually contains a resolve node (H4) — the review
 * footer's resolve button dispatches an action that throws without one, so
 * the chain affordance renders only when the chain exists.
 */
export const hasResolveNode = (flow: FlowData): boolean =>
  flow.nodes.some((n) => n.type === RESOLVE_NODE_TYPE);
