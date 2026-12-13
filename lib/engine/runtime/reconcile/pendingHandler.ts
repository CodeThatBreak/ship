import 'server-only';

import type { FlowRow } from '../../../db/rows';
import type { PendingHost } from './types/reconcile';

/**
 * PendingHandler — the `pending` row of the reconcile matrix (T07): a node
 * still `pending` in an ACTIVE flow whose join conditions are satisfied was
 * stranded by a lost advance (crash between the upstream terminal and the
 * edge walk) or a lost flow start. The staging cluster re-drives it —
 * start when the join holds, skip when every incoming edge resolved
 * inactive — behind the same claim fences as the live path, so a replay
 * converges and a concurrent live start loses atomically.
 *
 * Recency guard (mirrors DoneHandler): a freshly-pending node is skipped
 * for one window — the normal start/advance paths own the first attempt,
 * and this handler is the backstop for the attempt that never landed, not
 * a competitor to it. Manual nodes never start here (manual-entry flows
 * stay dormant until the user runs them).
 *
 * Must never: write `nodes.status` directly (the stage claim and the
 * declared `skipBranch` transition own every write), start a node whose
 * join is unsatisfied, or act inside the recency window.
 */
export class PendingHandler {
  constructor(private readonly host: PendingHost) {}

  async handle(flow: FlowRow, node: { nodeKey: string; recentlySettled: boolean }): Promise<void> {
    if (node.recentlySettled) return;
    await this.host.startReadyPendingNode(flow.id, node.nodeKey);
  }
}
