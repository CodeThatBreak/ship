import 'server-only';

import { db } from '../../../db/app';
import type { EventMeta } from '../../../db/types/eventMeta';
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
 * row id (the activity feed joins on nodeKey); every lifecycle event stamps
 * the sandbox activity group + the node's attempt id on the `meta` columns
 * (`activityGroup` / `attemptId`) — never a dual-write into `data`.
 *
 * Must-never: never extend node leases from here — lease heartbeats are the
 * node's job (`withHeartbeat` in the verify node), so the sandbox runtime
 * stays decoupled from the claim lifecycle; never stamp a stranger's node —
 * nodeKey is resolved from the flow's own rows only.
 */
export class SandboxActivity {
  /**
   * The data + meta for a sandbox lifecycle event, resolved in ONE node
   * lookup. `data` carries the caller's extra fields and the attributed
   * nodeKey (when one exists) — feed routing, not grouping. The activity
   * group and the node's attempt id ride the event's `meta` columns — no
   * dual-write into `data`. `meta` is returned under the same gating as
   * `data`: whenever a payload would have been emitted, `undefined` otherwise.
   */
  async lifecycle(
    flowId: string,
    nodeId: string | null | undefined,
    extra?: Record<string, unknown>
  ): Promise<{ data: Record<string, unknown> | undefined; meta: EventMeta | undefined }> {
    const row = await this.nodeRowFor(flowId, nodeId);
    const nodeKey = row?.nodeKey;
    if (!nodeKey && !extra) return { data: undefined, meta: undefined };
    const attemptId = row?.attemptId;
    return {
      data: {
        ...(extra ?? {}),
        ...(nodeKey ? { nodeKey } : {}),
      },
      meta: { activityGroup: ACTIVITY_GROUP.SANDBOX, ...(attemptId ? { attemptId } : {}) },
    };
  }

  /** The attributed node row's routing key + attempt id (the flow's own rows only). */
  private async nodeRowFor(
    flowId: string,
    nodeId: string | null | undefined
  ): Promise<{ nodeKey: string; attemptId: string | null } | null> {
    if (!nodeId) return null;
    return db.prisma.node.findFirst({
      where: { id: nodeId, flowId },
      select: { nodeKey: true, attemptId: true },
    });
  }
}
