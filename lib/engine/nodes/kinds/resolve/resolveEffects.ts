import 'server-only';

/**
 * Applies the resolve contract's decisions against the MR and the local
 * comment rows — the effect-apply half of the contract (`ResolveOutputContract`
 * is the parse half). Replaces the blanket "resolve on any code change" gate
 * (G2) with the per-comment decision matrix (§3) plus the G8/G9/G10 fixes:
 * non-resolvable threads never host-call, one host resolve per discussion
 * marks every row of the thread, and posted replies are recorded locally so
 * the poller/webhook cannot re-open them.
 *
 * Host-effect retry classification (T18) — per effect kind:
 *  - `reply` is a non-idempotent POST (creates a note): NEVER blind-retried.
 *    A 429 (rejected before processing) retries boundedly; an ambiguous
 *    failure (timeout/5xx — the note may have landed) records the attempt
 *    hash in the ledger IMMEDIATELY, reconciles against the thread notes
 *    (`listComments`), and fails loud this application when not found — the
 *    next application reconciles again BEFORE re-posting (below). Residual:
 *    a note that lands but stays invisible to the listing past the next
 *    application's reconcile, met by a differently-worded re-decision, can
 *    still produce a second (different) reply — exact-body duplicates are
 *    prevented; that window is accepted and documented over silent dupes.
 *  - `resolve` is an idempotent PUT (resolved=true): the bounded
 *    `withHostRetry` (G5) is safe as-is — repeating it converges.
 *  - `localClose` never touches the host.
 *
 * Every landed effect is journaled into the artifact ledger after it lands
 * (the review `persistProgress` precedent), so re-application — restart
 * recovery (§6 layer 4) — skips what the host already has instead of
 * replying to itself (G10). Domain constants live in `constants/` and the
 * shared types in `types/resolveEffects.ts`.
 */
import { EVENT_KIND } from '../../../constants/vocabulary';
import type { GitHostResolver, GitHostService, HostNote } from '../../../ports/gitHost';
import type { NodeSupport } from '../../shared/nodeSupport';
import { RESOLVE_COMMENT_ACTION } from './constants/commentActions';
import { HOST_RETRY_EXTRA_ATTEMPTS } from './constants/hostRetry';
import type {
  HostRetrySleep,
  ResolveEffectCounts,
  ResolveEffectInput,
  ResolveEffectLedger,
  ResolveEffectResult,
  ResolvePlannedEffect,
} from './types/resolveEffects';
import { planResolveEffects } from './utils/planResolveEffects';
import {
  defaultSleep,
  withHostRetry,
  isAuthHostError,
  isAmbiguousHostError,
  isRateLimitedHostError,
  hostRetryBackoffMs,
} from './utils/hostRetry';
import { replyHash } from './utils/replyHash';
import { errorMessage } from './utils/errorMessage';

// ── application ──────────────────────────────────────────────────────────────

/**
 * Applies the planned contract — constructor-injected `NodeSupport` +
 * `GitHostResolver` (AGENTS §3.1; the `ReviewNode` seam). Applies in plan
 * order, journals every landed effect into the ledger via
 * `persistProgress`, and never lets one failing effect stop the rest: a
 * permanently failing host effect emits an error event, counts, and the run
 * moves on with the thread left open. An AUTH failure (401/403, F-R18) sets
 * the `authFailure` flag — the finisher turns it into a failed outcome.
 */
export class ResolveEffects {
  constructor(
    private readonly support: NodeSupport,
    private readonly gitHosts: GitHostResolver,
    private readonly sleep: HostRetrySleep = defaultSleep
  ) {}

  async apply(input: ResolveEffectInput): Promise<ResolveEffectResult> {
    const plan = planResolveEffects(input);
    for (const warning of plan.warnings) {
      await this.support.emit(input.flowId, input.nodeId, EVENT_KIND.LOG, warning);
    }

    const ledger: ResolveEffectLedger = {
      replies: [...input.ledger.replies],
      resolvedDiscussions: [...input.ledger.resolvedDiscussions],
      attemptedReplyHashes: [...(input.ledger.attemptedReplyHashes ?? [])],
    };
    const postedHashes = new Set(ledger.replies.map(r => r.hash));
    const resolvedThreads = new Set(ledger.resolvedDiscussions);
    const attemptedHashes = new Set(ledger.attemptedReplyHashes);
    const syncAttempted = (): void => {
      ledger.attemptedReplyHashes = [...attemptedHashes];
    };
    const counts: ResolveEffectCounts = {
      resolved: 0,
      replied: 0,
      wontfix: 0,
      skipped: 0,
      hostFailures: 0,
      authFailure: false,
    };
    counts.wontfix += input.response.decisions.filter(d => d.action === RESOLVE_COMMENT_ACTION.WONTFIX).length;
    counts.skipped +=
      plan.degradedSkips.length +
      input.response.decisions.filter(d => d.action === RESOLVE_COMMENT_ACTION.SKIPPED).length;

    const host = await this.gitHosts.forRepo(input.repoUrl, input.executionMode);
    const persist = async () => input.persistProgress(ledger);

    for (const effect of plan.effects) {
      if (effect.kind === 'reply') {
        const hash = replyHash(input.mrIid, effect.threadId, effect.body);
        if (postedHashes.has(hash)) continue; // re-application: the host already has the reply (G10)
        try {
          const note = await this.postReply(input, host, effect, hash, attemptedHashes, syncAttempted, persist);
          ledger.replies.push({ hash, noteId: note.id });
          attemptedHashes.delete(hash);
          syncAttempted();
          counts.replied += 1;
          // G10 self-ingestion guard: close the posted reply locally before the
          // poller/webhook can deliver it back as a new open comment
          await this.support.recordAgentReply({
            flowId: input.flowId,
            mrIid: input.mrIid,
            discussionId: effect.threadId,
            body: effect.body,
            note,
          });
          await persist();
        } catch (e) {
          counts.hostFailures += 1;
          if (isAuthHostError(e)) counts.authFailure = true;
          await this.support.emit(
            input.flowId,
            input.nodeId,
            EVENT_KIND.ERROR,
            `could not post reply to MR thread ${effect.threadId} for comment ${effect.commentId}: ${errorMessage(e).slice(0, 200)}`
          );
        }
        continue;
      }

      if (effect.kind === 'localClose') {
        // G8: nothing on the host — never a failure, just bookkeeping
        await this.support.resolveComments(effect.rowIds);
        counts.resolved += 1;
        await persist();
        continue;
      }

      if (resolvedThreads.has(effect.threadId)) continue; // re-application: the host already closes it
      try {
        // T18: idempotent PUT (resolved=true converges on repeat) — the one
        // effect where bounded blind retry is safe
        await withHostRetry(() => host.resolveComment(input.repoUrl, input.mrIid, effect.threadId, true), this.sleep);
        ledger.resolvedDiscussions.push(effect.threadId);
        counts.resolved += 1;
        // G9: mark every open row of the discussion behind the one host call
        await this.support.resolveComments(effect.rowIds);
        await persist();
      } catch (e) {
        counts.hostFailures += 1;
        if (isAuthHostError(e)) counts.authFailure = true;
        await this.support.emit(
          input.flowId,
          input.nodeId,
          EVENT_KIND.ERROR,
          `could not resolve MR thread ${effect.threadId}: ${errorMessage(e).slice(0, 200)}`
        );
      }
    }

    return { ...counts, ledger };
  }

  /**
   * Post one reply note without ever blind-retrying the non-idempotent POST
   * (T18). A reply whose hash sits in the ledger's attempted set (an earlier
   * ambiguous failure, possibly in a crashed process) is reconciled against
   * the host's thread notes FIRST: found → that note is the result (no
   * re-post); definitively absent → post now; listing unavailable/failed →
   * throw (fail loud — posting blind could duplicate the landed note).
   * In-flight: 429s retry boundedly (rejected pre-processing, nothing
   * landed); an ambiguous timeout/5xx records the attempt + persists the
   * ledger at once, reconciles, and either returns the landed note or
   * throws — the NEXT application re-reconciles before re-posting, so a
   * delayed-visible note is still caught before any second POST.
   */
  private async postReply(
    input: ResolveEffectInput,
    host: GitHostService,
    effect: Extract<ResolvePlannedEffect, { kind: 'reply' }>,
    hash: string,
    attemptedHashes: Set<string>,
    syncAttempted: () => void,
    persist: () => Promise<void>
  ): Promise<HostNote> {
    const post = (): Promise<HostNote> => host.replyToComment(input.repoUrl, input.mrIid, effect.threadId, effect.body);

    if (attemptedHashes.has(hash)) {
      const reconciled = await this.reconcileLandedReply(input, host, effect);
      if (!reconciled.definitive) {
        throw new Error(
          `reply for comment ${effect.commentId} was attempted before with an unknown outcome and thread notes cannot be listed to reconcile; refusing to re-post blindly`
        );
      }
      if (reconciled.note) return reconciled.note;
      // definitively absent on the host — the earlier attempt never landed
    }

    for (let attempt = 0; ; attempt++) {
      try {
        return await post();
      } catch (e) {
        if (isAmbiguousHostError(e)) {
          // record intent FIRST (persisted), so even a crash here leaves the
          // attempted hash for the next application's reconcile-before-post
          attemptedHashes.add(hash);
          syncAttempted();
          await persist();
          const reconciled = await this.reconcileLandedReply(input, host, effect);
          if (reconciled.note) return reconciled.note;
          throw e; // fail loud this application; never re-post blind (T18)
        }
        if (isRateLimitedHostError(e) && attempt < HOST_RETRY_EXTRA_ATTEMPTS) {
          await this.sleep(hostRetryBackoffMs(e, attempt));
          continue;
        }
        throw e;
      }
    }
  }

  /**
   * Look for this exact reply already landed in its thread (the T17
   * `listComments` reconcile precedent, narrowed to the thread). `definitive`
   * is false when the listing is unavailable or fails — the caller must not
   * treat that as "absent". Body match is exact: the same body in the same
   * thread, unledgered, is our timed-out post until proven otherwise.
   */
  private async reconcileLandedReply(
    input: ResolveEffectInput,
    host: GitHostService,
    effect: Extract<ResolvePlannedEffect, { kind: 'reply' }>
  ): Promise<{ definitive: boolean; note: HostNote | null }> {
    if (typeof host.listComments !== 'function') return { definitive: false, note: null };
    let existing: Awaited<ReturnType<GitHostService['listComments']>>;
    try {
      existing = await host.listComments(input.repoUrl, input.mrIid);
    } catch {
      return { definitive: false, note: null };
    }
    const match = existing.find(c => c.threadId === effect.threadId && c.body === effect.body);
    if (!match) return { definitive: true, note: null };
    return { definitive: true, note: { id: match.id, author: match.author, createdAt: match.createdAt } };
  }
}
