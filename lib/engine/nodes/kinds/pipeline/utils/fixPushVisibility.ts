import 'server-only';

import type { Pipeline } from '../../../../ports/gitHost';
import type { FlowCtx } from '../../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../../shared/nodeSupport';
import type { GateProgress } from '../types/gateProgress';

/**
 * F9 fix-push visibility (pipeline-external-watch.md): a grace end while the
 * MR head is still a pipeline the loop already fixed means the fix run's
 * push never landed — the head sha is unchanged, so the OLD pipeline is the
 * `ok` head with its id in `progress.fixedIds`. A new head (id not in
 * fixedIds) or a stale/error head means the push landed — no event. The
 * caller keeps this edge-triggered: the grace state is cleared right after
 * the call, so the event is one-shot per fix attempt.
 */
export const emitFixHeadNotMoved = async (
  support: NodeSupport,
  ctx: FlowCtx,
  node: { id: string },
  progress: GateProgress,
  head: Pipeline | null
): Promise<void> => {
  if (progress.fixWaitStart == null || head == null || !progress.fixedIds.includes(head.id)) return;
  await support.emitLifecycle(
    ctx.flow.id,
    node.id,
    `fix run ${progress.fixes} did not move the MR head. Its push may have failed`
  );
};
