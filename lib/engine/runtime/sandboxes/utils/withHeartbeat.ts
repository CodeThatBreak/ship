import 'server-only';

import type { NodeSupport } from '../../../nodes/shared/nodeSupport';

/** Keep a node's lease alive across a long await: the reconciler treats an
 *  expired lease as a dead claim (Invariant 2), so provisioning/verify waits
 *  re-extend on an interval — the GateWaitLoop's per-cycle heartbeat, lifted. */
export const withHeartbeat = async <T>(
  support: NodeSupport,
  nodeId: string,
  work: Promise<T>,
  intervalMs = 15_000
): Promise<T> => {
  const timer = setInterval(() => void support.heartbeatLeases(nodeId, null), intervalMs);
  try {
    return await work;
  } finally {
    clearInterval(timer);
  }
};
