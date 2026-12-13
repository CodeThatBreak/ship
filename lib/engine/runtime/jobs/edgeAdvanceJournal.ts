import 'server-only';

import { JOB_KIND, type EdgeAdvanceMode } from './constants/jobVocabulary';
import { edgeAdvanceDedupKey } from './utils/jobDedupKeys';
import { JobQueue } from './jobQueue';
import type { TriggerSource } from '../triggers/types/triggerGateway';
import type { QueryExecutor } from '../../../db/database';

/**
 * EdgeAdvanceJournal — the write-ahead journal for post-terminal follow-ons
 * (T06, Invariant 7): a node's success terminal is committed by the
 * transition authority in one transaction, but the follow-on (the
 * afterSuccess/afterApproval effects and the template edge walk) runs
 * after it. The INTENT is therefore enqueued as an `edge_advance` job
 * before/independently of the dispatch:
 *
 *  - `intent` persists the intent and resolves the owning row (a live
 *    intent for the same (flow, node, mode) dedups into its row);
 *  - `dispatch` claims that row and runs the follow-on under the claim —
 *    completing the job (freeing the dedup key) on success, requeueing
 *    with backoff on failure so the worker sweep re-drives it;
 *  - `run` is the inline composition of the two for callers that dispatch
 *    synchronously.
 *
 * A crash anywhere between the terminal commit and a completed dispatch
 * leaves the intent `queued`/`claimed` in `jobs`; the poller's sweep
 * re-claims it and the EdgeAdvanceHandler re-drives the raw follow-on.
 * Every follow-on is idempotent under replay (artifact approval,
 * dedup-keyed MR creation, claim-fenced stage starts), so no fencing
 * beyond the claim is needed here.
 *
 * Must never: run the follow-on before the intent is persisted (that is
 * the whole point), or complete a job it did not claim.
 */
export class EdgeAdvanceJournal {
  constructor(private readonly jobs: JobQueue = new JobQueue()) {}

  /** Persist the follow-on intent; resolves the owning job row's id (the
   *  fresh row, or the live row a duplicate intent deduped into). */
  async intent(
    flowId: string,
    nodeKey: string,
    mode: EdgeAdvanceMode,
    source?: TriggerSource,
    /** join the insert into a caller transaction (T06: the MR persist
     *  transaction enqueues the advance intent in the same commit) */
    tx?: QueryExecutor
  ): Promise<string> {
    const dedupKey = edgeAdvanceDedupKey(flowId, nodeKey, mode);
    const { id, deduplicated } = await this.jobs.enqueue(
      {
        kind: JOB_KIND.EDGE_ADVANCE,
        flowId,
        dedupKey,
        payload: { flowId, nodeKey, mode, ...(source ? { source } : {}) },
      },
      tx
    );
    if (!deduplicated) return id;
    // a live intent owns this follow-on — resolve ITS row so the dispatch
    // claims (or defers to) the actual owner, never the phantom id above
    return (await this.jobs.findIdByDedupKey(dedupKey)) ?? id;
  }

  /** Claim a journaled intent and run its follow-on under the claim.
   *  `false` = another holder owns it (defer); a follow-on failure
   *  requeues the job with backoff and rethrows. */
  async dispatch(jobId: string, work: () => Promise<void>): Promise<boolean> {
    return this.jobs.runClaimed(jobId, work);
  }

  /** Journal-then-dispatch in one call (the synchronous follow-on paths). */
  async run(
    flowId: string,
    nodeKey: string,
    mode: EdgeAdvanceMode,
    source: TriggerSource | undefined,
    work: () => Promise<void>
  ): Promise<boolean> {
    const jobId = await this.intent(flowId, nodeKey, mode, source);
    return this.dispatch(jobId, work);
  }
}
