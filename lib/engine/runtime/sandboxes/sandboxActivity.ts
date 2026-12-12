import 'server-only';

import { db } from '../../../db/app';
import { ACTIVITY_GROUP } from '@/constants/events';

/**
 * SandboxActivity — lifecycle-event attribution for the sandbox runtime (the
 * WorktreeActivity analog, minus the lease heartbeat). Resolves the activity
 * feed's routing key (nodeKey, never the node row id) for the manager's
 * lifecycle events and stamps the sandbox activity group, so provisioning →
 * ready spans read as one feed section even when the app takes minutes to
 * boot.
 *
 * Invariants: events routed to a node carry the node's `node_key`, never the
 * row id (the activity feed joins on nodeKey); every event data payload
 * carries `activityGroup: ACTIVITY_GROUP.SANDBOX`.
 *
 * Must-never: never extend node leases from here — lease heartbeats are the
 * node's job (`withHeartbeat` in the verify node), so the sandbox runtime
 * stays decoupled from the claim lifecycle; never stamp a stranger's node —
 * nodeKey is resolved from the flow's own rows only.
 */
export class SandboxActivity {
  /**
   * The `data` payload for a sandbox lifecycle event: the caller's extra
   * fields, the attributed nodeKey (when one exists), and the sandbox
   * activity group.
   */
  async lifecycleData(
    flowId: string,
    nodeId: string | null | undefined,
    extra?: Record<string, unknown>
  ): Promise<Record<string, unknown> | undefined> {
    const nodeKey = await this.nodeKeyFor(flowId, nodeId);
    if (!nodeKey && !extra) return undefined;
    return {
      ...(extra ?? {}),
      ...(nodeKey ? { nodeKey } : {}),
      activityGroup: ACTIVITY_GROUP.SANDBOX,
    };
  }

  /** Resolve feed routing key from a node row id (never use the row id as nodeKey). */
  private async nodeKeyFor(flowId: string, nodeId: string | null | undefined): Promise<string | undefined> {
    if (!nodeId) return undefined;
    const row = await db.prisma.node.findFirst({ where: { id: nodeId, flowId }, select: { nodeKey: true } });
    return row?.nodeKey;
  }
}
