import 'server-only';

/**
 * The central node approval gate (node-trigger-approval-split-plan §3.1): the
 * ONE policy every node outcome consults to decide whether a successful
 * result holds at `awaiting_approval` instead of finishing `done`. Phase 2
 * injects it into `NodeSupport` from `lib/composition/container.ts`; the
 * production implementation is `GraphNodeApprovalPolicy` (over the frozen
 * template graph).
 */
export interface NodeApprovalPolicy {
  /** Whether the flow's node holds its successful output for user approval. */
  requiresApproval(flowId: string, nodeKey: string): Promise<boolean>;
}
