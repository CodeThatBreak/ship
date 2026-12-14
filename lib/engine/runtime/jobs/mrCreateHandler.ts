import 'server-only';

import type { ChangeRequest } from '../../ports/gitHost';
import { isCommitError, mergeRequests, type CommitError } from '../../nodes/kinds/mergeRequest/mergeRequestExports';
import { JobQueue } from './jobQueue';
import { mrCreatePayloadSchema } from './schemas/jobPayloads';
import { EDGE_ADVANCE_MODE, MR_CREATE_DEFAULTS } from './constants/jobVocabulary';
import { EdgeAdvanceJournal } from './edgeAdvanceJournal';
import type { JobRecord, MrCreateEngine, MrCreateFixTarget } from './types/job';
/**
 * MrCreateHandler — dispatches a claimed `mr_create` job (step 06 task 5,
 * Invariant 7): the MR-creation sequence (create-or-adopt + the bounded
 * commit-fix retry) is journaled write-ahead through the jobs table.
 *
 * - Success: `create` persists the branch/flow MR rows and completes the job
 *   in ONE transaction (`onPersist`) — a crash before it lands is healed by
 *   the sweep's re-claim, whose adopt path (`listChangeRequestsByBranch`)
 *   picks up the existing MR instead of duplicating it.
 * - `CommitError` (fix budget exhausted): a NORMAL terminal, not a crash —
 *   the mr-failed event + the declared handback/failure transition record
 *   the outcome (moved here from sdlcChain's catch) and the job completes.
 *   The terminal follows the payload's enqueue-time gate snapshot
 *   (`approvalRequired`, defaulted `true` for pre-cutover payloads): gate on
 *   → `mrHandback` to `awaiting_approval` (the "Approve & create MR" button
 *   reappears); gate off → `mrFail` to `failed` (the Retry button — no
 *   approval prompt, node-trigger-approval-split plan §4.3).
 * - Any other error: rethrow — the JobQueue requeues with backoff and
 *   terminal-fails past {@link JOB_LIMITS.MAX_ATTEMPTS} with a typed event.
 *   Infra failures (network/auth/API) now AUTO-RETRY instead of handing the
 *   build back — the journaling win; the developer is no longer the retry
 *   loop for transient host errors.
 *
 * Must never: run host I/O inside the persist transaction, swallow a
 * non-CommitError (the retry budget owns infra outcomes), or hand back a
 * build node for a crash the queue can recover on its own.
 */
export class MrCreateHandler {
  constructor(
    private readonly engine: MrCreateEngine,
    private readonly jobs: JobQueue,
    private readonly runFix: (target: MrCreateFixTarget, attempt: number, error: CommitError) => Promise<void>
  ) {}

  /** `null` = the branch's creation ended in a recorded failure (or a live
   *  intent defers it) — the caller must not advance past the build. */
  async handle(job: JobRecord): Promise<ChangeRequest | null> {
    const parsed = mrCreatePayloadSchema.safeParse(job.payload);
    if (!parsed.success) {
      throw new Error(`mr_create payload failed validation: ${parsed.error.message}`);
    }
    const p = parsed.data;
    const maxAttempts = p.maxCommitFixAttempts ?? MR_CREATE_DEFAULTS.MAX_COMMIT_FIX_ATTEMPTS;
    // pre-cutover payloads carry no gate snapshot — they behave gate-on
    // (node-trigger-approval-split plan §4.3: the default is pinned by test)
    const approvalRequired = p.approvalRequired ?? true;
    const target: MrCreateFixTarget = {
      flowId: p.flowId,
      buildKey: p.emitNodeKey ?? '',
      branch: p.branchName ?? null,
      maxAttempts,
      approvalRequired,
    };
    try {
      return await mergeRequests.createWithFixes(await this.engine.ctx(p.flowId), p.branchName, {
        maxAttempts,
        emitNodeKey: p.emitNodeKey,
        gateKey: p.gateKey,
        reviewKey: p.reviewKey,
        labels: p.labels,
        skipGateReviewReset: p.skipGateReviewReset,
        runFix: (attempt, error) => this.runFix(target, attempt, error),
        onPersist: async tx => {
          // the flows-row update + the job's completion land in the SAME
          // transaction (the step's explicit requirement) — `complete`
          // frees the dedup key in that same statement, so a crash cannot
          // split completion from the free and a re-approve can enqueue a
          // fresh intent (T04)
          await this.jobs.complete(job.id, job.attempts, tx);
          // T06: journal the build's edge-advance intent in the SAME
          // transaction — a crash after the MR persisted but before the
          // caller's advance dispatch cannot strand the downstream gate;
          // the queued intent is re-driven by the sweep (and the inline
          // caller joins this live intent instead of enqueueing a second)
          if (p.emitNodeKey) {
            await new EdgeAdvanceJournal(this.jobs).intent(
              p.flowId,
              p.emitNodeKey,
              EDGE_ADVANCE_MODE.ADVANCE,
              undefined,
              tx
            );
          }
        },
      });
    } catch (e: unknown) {
      if (!isCommitError(e) || !p.emitNodeKey) throw e;
      // budget exhausted — a normal terminal: record the outcome in the feed
      // and revert the build to the terminal its gate dictates (moved here
      // from sdlcChain's catch)
      const message = approvalRequired
        ? `MR creation failed: ${e.message}. Fix the issue, then click "Approve & create MR" again to retry`
        : `MR creation failed: ${e.message}. The build is marked failed; retry it once the push issue is fixed`;
      await this.engine.emitMrFailed(p.flowId, p.emitNodeKey, message, {
        branchName: p.branchName,
        nodeKey: p.emitNodeKey,
        detail: e.detail !== e.message ? e.detail : undefined,
      });
      await this.engine.setNodeStatus(p.flowId, p.emitNodeKey, approvalRequired ? 'mrHandback' : 'mrFail');
      await this.jobs.complete(job.id, job.attempts);
      return null;
    }
  }
}
