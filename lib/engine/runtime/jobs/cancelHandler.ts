import 'server-only';

import { db } from '../../../db/app';
import { NotFoundError } from '../../../errors';
import { engineParts, nodeSupport } from '../../../composition/container';
import { agentPortRegistry } from '../../ports/agentPort';
import { NODE_STATUS } from '../../constants/nodeStatus';
import { RUN_STATUS } from '../../constants/vocabulary';
import { resolveRunMode } from '../../utils/runMode';
import { cancelPayloadSchema } from './schemas/jobPayloads';
import { JOB_KIND } from './constants/jobVocabulary';
import { JobQueue } from './jobQueue';
import { cancelDedupKey } from './utils/jobDedupKeys';
import type { JobRecord } from './types/job';

/** The statuses a cancel may finalize (the `cancel` transition's from-set). */
const CANCELABLE_STATUSES: readonly string[] = [
  NODE_STATUS.RUNNING,
  NODE_STATUS.WAITING,
  NODE_STATUS.AWAITING_APPROVAL,
];

/**
 * CancelHandler — finalizes a claimed `cancel` job (step 06 task 4,
 * Invariant 7): the cancel intent is journaled write-ahead, the remote
 * cancel (agent-port kill per running run row) happens OUTSIDE any
 * transaction, then the declared `cancel` transition through the authority
 * and the flow touch.
 *
 * Used by BOTH callers — `flowEngine.cancelNode` (inline: claim the intent
 * it just enqueued and run this handler) and the worker sweep's
 * `reclaimExpired` (a crash between claim and finalize) — one finalize path,
 * so the crash window is closed by the claim, not by duplicated logic.
 *
 * Idempotent: a node already out of the cancel from-set (terminal — the
 * cancel landed before the crash, or a concurrent writer raced it) is a
 * no-op; the caller still completes the job, and `JobQueue.complete`
 * frees the dedup key in that same statement — including on this early
 * return, so a later cancel-after-retry enqueues fresh (T04). Ownership
 * note (step 06 risk): the job sweep is the ONLY second writer to the
 * runs rows here — only a re-claimed cancel job finalizes orphaned intents.
 *
 * Must never: finalize a node in a status the `cancel` transition's from-set
 * does not declare, or accept an unvalidated payload.
 */
export class CancelHandler {
  /**
   * Journal-then-finalize one node's cancel (T35): write the `cancel`
   * intent ahead (`cancelDedupKey`), then run {@link handle} under the
   * claim via the inline dispatch envelope. The ONE journal path shared
   * by `FlowCancelService.cancel` and `FlowFinishService`'s held-node
   * cascade — a deduplicated intent or a claim lost to the sweep defers
   * silently to the live finalize, and a handler throw surfaces with the
   * claim left in place (`onFailure: 'leaveClaimed'`) so lease expiry
   * re-claims it, exactly as the two copies behaved.
   */
  async journalAndRun(
    flowId: string,
    nodeKey: string,
    opts?: { jobs?: JobQueue }
  ): Promise<void> {
    const jobs = opts?.jobs ?? new JobQueue();
    await jobs.dispatchInline({
      kind: JOB_KIND.CANCEL,
      flowId,
      dedupKey: cancelDedupKey(flowId, nodeKey),
      payload: { flowId, nodeKey },
      onFailure: 'leaveClaimed',
      handler: job => this.handle(job),
    });
  }

  async handle(job: JobRecord): Promise<void> {
    const parsed = cancelPayloadSchema.safeParse(job.payload);
    if (!parsed.success) {
      throw new Error(`cancel payload failed validation: ${parsed.error.message}`);
    }
    const { flowId, nodeKey } = parsed.data;
    const node = await nodeSupport.optionalNodeByKey(flowId, nodeKey);
    if (!node) throw new NotFoundError('node', nodeKey);
    if (!CANCELABLE_STATUSES.includes(node.status)) return; // already terminal — the cancel landed before the crash

    const flow = await db.prisma.flow.findUnique({
      where: { id: flowId },
      select: { executionMode: true },
    });
    const mode = resolveRunMode(flow?.executionMode);
    // remote cancel per running run row (local mode kills the in-process run)
    const active = await db.prisma.run.findMany({
      where: { nodeId: node.id, status: RUN_STATUS.RUNNING },
      select: { runRef: true },
    });
    for (const r of active) {
      await (await agentPortRegistry.forMode(mode)).cancel({ runId: r.runRef });
    }
    // the interrupted run rows drop their leases; the cancel transition then
    // clears the durable wait + node lease with the status
    await db.prisma.run.updateMany({
      where: { nodeId: node.id, status: RUN_STATUS.RUNNING },
      data: { status: RUN_STATUS.ERROR, leaseUntil: null, updatedAt: db.now() },
    });
    await engineParts.transitions.applyOrThrow(flowId, nodeKey, 'cancel');
    await db.prisma.flow.update({ where: { id: flowId }, data: { updatedAt: db.now() } });
  }
}
