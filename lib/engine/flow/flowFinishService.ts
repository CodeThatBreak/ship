import 'server-only';

import { FLOW_STATUS } from '@/constants/flow';
import { db } from '../../db/app';
import { engineParts } from '../../composition/container';
import { ConflictError, NotFoundError } from '../../errors';
import { NODE_STATUS } from '../constants/nodeStatus';
import { CancelHandler } from '../runtime/jobs/cancelHandler';
import { JOB_KIND } from '../runtime/jobs/constants/jobVocabulary';
import { cancelDedupKey } from '../runtime/jobs/utils/jobDedupKeys';
import { JobQueue } from '../runtime/jobs/jobQueue';
import { FINISH_HELD_NODE_STATUS_SET, FLOW_FINISHED_EVENT } from './constants/flowFinish';
import type { FinishHost } from './types/finishHost';

/**
 * FlowFinishService — the manual Mark-finished action (flow-lifecycle plan
 * §1.4): the stale-flow escape hatch for a flow whose work cannot settle (an
 * abandoned event listener with a null-deadline wait, a held approval nobody
 * will answer). Mirrors {@link FlowCancelService}'s journal shape per node.
 *
 * Sequence (each step guarded before the next):
 *  1. Refuse live work — ANY `running` node throws a typed ConflictError
 *     ("stop the run first"; the Stop Run affordance exists). Checked BEFORE
 *     any write. This is a pre-flight read, not a fence: a node claiming in
 *     the window between the check and the stamp lands on a terminal flow —
 *     the Stage 1.3 heal pass re-opens it within one tick (INV-F4 backstop).
 *  2. Refuse a terminal flow — a second finish is a typed conflict.
 *  3. Cascade-cancel the held nodes (`waiting`/`awaiting_approval`/`approved`).
 *     `waiting`/`awaiting_approval` go through the EXISTING cancel journal —
 *     `JOB_KIND.CANCEL` + `cancelDedupKey` + claim-by-id + `CancelHandler` +
 *     complete, exactly as FlowCancelService runs it per node; the journal
 *     closes the crash window via the claim. An `approved` node is outside
 *     the `cancel` transition's from-set (the handler no-ops for it), so it
 *     instead takes the declared `finishApproved` forced terminal
 *     (`approved -> done`, T09) through the transition authority in the same
 *     best-effort pass — a single CAS, so no journal is needed to close its
 *     crash window. Best-effort over a settling flow: a node that vanished
 *     or left the held set since the read is skipped silently. Without the
 *     forced terminal the verdict below would stamp the flow terminal over
 *     a blocking `approved` node and the heal pass would re-open it within
 *     one tick, making Finish a no-op exactly where it is needed.
 *  4. Forced completion CAS — the ONE place the `CASE WHEN` verdict stamp may
 *     live (decision 3: the reconciler only ever auto-writes `done`; decision
 *     4: `failed` at flow level is exclusively the manual verdict). Safe
 *     because running work was refused (step 1) and in-flight work was just
 *     cancelled (step 3). Verdict semantics: `failed` when ANY node is
 *     `failed` at close time — a cancelled listener lands `failed` through
 *     the `cancel` transition, so a flow closed over an abandoned listener
 *     closes `failed` (a cancelled node IS a failed node at close time);
 *     otherwise `done`. Zero rows (the flow went terminal concurrently)
 *     throws a typed ConflictError — the action stays honest.
 *  5. One lifecycle announcement ("flow marked finished by a developer")
 *     through the host's `TransitionEvents` door.
 *
 * Must never: cancel a `running` node here (the user stops the run — the
 * cancel path owns live work), write the `CASE WHEN` verdict from the
 * reconciler (decisions 3/4 — this file is the only writer), journal a cancel
 * outside the `JOB_KIND.CANCEL` + `cancelDedupKey` path (one finalize path,
 * step 06 task 4), or invent an event kind outside `EVENT_KIND`.
 */
export class FlowFinishService {
  constructor(private readonly host: FinishHost) {}

  async finish(flowId: string): Promise<void> {
    // 1. refuse live work — BEFORE any write
    const nodes = await db.prisma.node.findMany({
      where: { flowId },
      select: { nodeKey: true, status: true },
    });
    const running = nodes.find(n => n.status === NODE_STATUS.RUNNING);
    if (running) {
      throw new ConflictError(
        `node ${running.nodeKey} is still running — stop the run first, then mark the flow finished`
      );
    }
    // 2. refuse a terminal flow (a second finish is a typed conflict)
    const flow = await db.prisma.flow.findUnique({ where: { id: flowId }, select: { status: true } });
    if (!flow) throw new NotFoundError('flow', flowId);
    if (flow.status !== FLOW_STATUS.ACTIVE) {
      throw new ConflictError(`flow is already ${flow.status} — only an active flow can be marked finished`);
    }
    // 3. cascade-cancel the held nodes through the existing cancel journal
    for (const node of nodes) {
      if (!FINISH_HELD_NODE_STATUS_SET.has(node.status)) continue;
      await this.cancelHeldNode(flowId, node.nodeKey);
    }
    // 4. the forced completion CAS — the ONLY `CASE WHEN` verdict writer
    const stamped = await db.prisma.$queryRawUnsafe<{ status: string }[]>(
      `UPDATE flows
       SET status = CASE WHEN EXISTS (
              SELECT 1 FROM nodes WHERE flow_id = $1 AND status = $2
            ) THEN $3::flow_status ELSE $4::flow_status END,
           updated_at = now()
       WHERE id = $1 AND status = $5
       RETURNING status`,
      flowId,
      NODE_STATUS.FAILED,
      FLOW_STATUS.FAILED,
      FLOW_STATUS.DONE,
      FLOW_STATUS.ACTIVE
    );
    const verdict = stamped[0]?.status;
    if (!verdict) throw new ConflictError('flow is no longer active');
    // 5. the announcement (free-text MESSAGE; the KIND stays in EVENT_KIND)
    await this.host.emitLifecycle(flowId, null, FLOW_FINISHED_EVENT, { verdict });
  }

  /** One held node's settle, journaled exactly as FlowCancelService runs its cancel — minus the upfront status guard (the pass is best-effort over a settling flow: a node that left the held set is skipped). An `approved` node takes the finish-only forced terminal instead of the cancel journal (T09, step 3 above) — keep that branch here, outside the journal envelope, so the shared cancel path stays finish-agnostic. */
  private readonly cancelHeldNode = async (flowId: string, nodeKey: string): Promise<void> => {
    // re-check at journal time — skip silently when the node vanished or
    // already settled past the held set
    const node = await db.prisma.node.findFirst({ where: { flowId, nodeKey }, select: { status: true } });
    if (!node || !FINISH_HELD_NODE_STATUS_SET.has(node.status)) return;
    if (node.status === NODE_STATUS.APPROVED) {
      // declared forced terminal (approved -> done with the finished
      // reason via the transition feed) — best-effort like the journal
      // path: a node that raced out of `approved` simply misses the CAS
      await engineParts.transitions.apply(flowId, nodeKey, 'finishApproved');
      return;
    }
    // write the intent first; whoever wins the claim finalizes — a crash
    // between claim and finalize leaves the job for the sweep's re-claim
    const jobs = new JobQueue();
    const { id: jobId, deduplicated } = await jobs.enqueue({
      kind: JOB_KIND.CANCEL,
      flowId,
      dedupKey: cancelDedupKey(flowId, nodeKey),
      payload: { flowId, nodeKey },
    });
    if (deduplicated) return; // a live intent owns the finalize
    const job = await jobs.claimById(jobId);
    if (!job) return; // the sweep (or a concurrent cancel) owns the finalize
    await jobs.runWithLeaseHeartbeat(job, () => new CancelHandler().handle(job)); // a throw surfaces here; the claim's lease expiry re-claims the job
    // `complete` frees the dedup key in the same statement — including the
    // handler's no-op path (a node that raced out of the cancel from-set),
    // so a later cancel of the node stays enqueueable (T04)
    await jobs.complete(jobId, job.attempts);
  };
}
