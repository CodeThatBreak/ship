import 'server-only';

import type { NodeSupport } from '../../../nodes/shared/nodeSupport';
import { moduleLogger } from '../../../../logging/logger';

const logger = moduleLogger('heartbeat');

/** Keep a node's lease alive across a long await: the reconciler treats an
 *  expired lease as a dead claim (Invariant 2), so provisioning/verify waits
 *  re-extend on an interval — the GateWaitLoop's per-cycle heartbeat, lifted. */
export const withHeartbeat = async <T>(
  support: NodeSupport,
  nodeId: string,
  work: Promise<T>,
  intervalMs = 15_000
): Promise<T> => {
  let inFlight = false;
  const timer = setInterval(() => {
    // skip a beat while the previous one is still in flight (a slow DB lease
    // write must not pile up overlapping heartbeats)
    if (inFlight) return;
    inFlight = true;
    void support
      .heartbeatLeases(nodeId, null)
      .catch((e: unknown) => {
        // a failed heartbeat is not fatal: the lease simply expires and the
        // reconciler treats the node as a dead claim, which is recoverable
        logger.warn({ err: e, nodeId }, 'lease heartbeat failed');
      })
      .finally(() => {
        inFlight = false;
      });
  }, intervalMs);
  try {
    return await work;
  } finally {
    clearInterval(timer);
  }
};
