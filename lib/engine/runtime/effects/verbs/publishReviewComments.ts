import 'server-only';

import type { FlowCtx } from '../../../nodes/shared/runContext/types/flowContext';
import type { NodeSupport } from '../../../nodes/shared/nodeSupport';
import type { GitHostResolver, GitHostService } from '../../../ports/gitHost';
import type { FactStore } from '../../../facts/factStore';
import type { TransitionEvents } from '../../transitions/transitionEvents';
import { ARTIFACT_KIND, EVENT_KIND } from '../../../constants/vocabulary';
import { FACT_KIND } from '../../../facts/types/facts';
import { configNumber, configString } from '../../../templates/nodeConfig';
import {
  REVIEW_NOTE_PREFIX,
  findReconciledInlineHashes,
  isPermanentReviewPostFailure,
  parseReviewComments,
  pendingReviewComments,
  reviewCommentPostHash,
  unionReviewLedger,
  type ReviewLedgerDelta,
} from '../../../nodes/kinds/review/reviewComments';
import {
  REVIEW_LEDGER_ARTIFACT_KIND,
  REVIEW_LEDGER_READ_LIMIT,
  REVIEW_LEDGER_STATE,
} from '../../../nodes/kinds/review/constants/ledger';
import { reviewCommentItemSchema, type ReviewCommentItem } from '../../../nodes/kinds/review/schema';
import { REVIEW_VERDICT_META_KEY, reviewVerdictOf } from './constants/reviewVerdict';
import type { EffectVerb } from '../constants/effectVerbs';
import type { VerbCtx } from './types/verbDescriptor';
import { EffectContractViolation } from './effectContractViolation';

/**
 * The `publish_review_comments` verb (task 19, design §4.2 use case 7):
 * posts a declarative review run's parsed comments to the established change
 * request — inline per-file comments or one summary note, exactly the
 * built-in review node's posting path, now declarable by any node's
 * `effects.afterSuccess` config.
 *
 * Invariants upheld:
 * - The verb runs under the node's claim — the declarative wildcard effect
 *   dispatched it after the post-terminal door fired; nothing here touches
 *   `nodes.status`.
 * - Required fact `change_request`: a flow without an established change
 *   request fails loudly — a typed `effect_contract_violation` event naming
 *   the verb and the missing fact, then the typed error — never a silent
 *   no-op and never a host call against an unestablished MR.
 * - Idempotency (the built-in's delta ledger, T17): every posted comment's
 *   stable hash persists as its own O(1) `review_ledger` delta artifact
 *   immediately after its host call (legacy full `postedHashes` arrays on
 *   `review` metas still union in), so a re-run posts only what the ledger
 *   does not hold. Dedupe runs BEFORE the `max_comments` cap. Before
 *   re-posting inline comments, pending ones are reconciled against the
 *   MR's existing thread notes (`listComments`) — a crash between the host
 *   post and its delta therefore cannot double-post an inline comment.
 *   Plain notes do not surface through that listing, so their one-comment
 *   crash window remains (documented residual, as in the built-in).
 * - Poisoned comments (T17): a permanently refused inline comment
 *   (`ValidationError` / 4xx-not-auth) is recorded `failed` with its reason,
 *   emitted loudly, and skipped — later comments still post, and retries
 *   skip it from the ledger instead of wedging. Transient failures (5xx,
 *   timeouts, auth) record nothing and throw, so the retry re-attempts.
 * - F2 / Invariant 7: git/host I/O runs outside any transaction; each delta
 *   write is its own single-purpose artifact transaction AFTER the host
 *   call landed. (No `jobs` journal: the ledger + reconcile are this
 *   sequence's idempotency mechanism, the review node's own precedent.)
 * - The review verdict (optional structured fact): a recognized
 *   `REVIEW_VERDICT` value on the node's output contract stamps the
 *   artifact meta, the downstream consumption riding the flow's contract
 *   layer (Invariant 5).
 *
 * Must never: write node status, resolve the MR itself (the established
 * `change_request` fact is the only target), or swallow a host failure —
 * the throw surfaces to the dispatcher and the ledger holds every comment
 * that DID land.
 */
export class PublishReviewComments {
  constructor(
    /** the closed verb id this instance runs (the descriptor's `id`) */
    private readonly verbId: EffectVerb,
    /** the repo-scoped git host resolution (the node-registered seam) */
    private readonly gitHosts: GitHostResolver,
    /** the flow context loader (the engine's read model — call-time resolved) */
    private readonly ctxOf: (flowId: string) => Promise<FlowCtx>,
    /** the fact vocabulary read model (the established change request) */
    private readonly facts: Pick<FactStore, 'changeRequestFact'>,
    /** the typed event emission primitive (the feed's error kind) */
    private readonly events: Pick<TransitionEvents, 'emit'>,
    /** the artifact persistence seam (the ledger's home — the node's rows) */
    private readonly support: Pick<
      NodeSupport,
      'nodeByKey' | 'latestArtifact' | 'artifactsOfKind' | 'saveArtifact'
    >
  ) {}

  /** Run the verb. Returns `true` when at least one comment landed this run
   *  — the wildcard effect's claim to the follow-on (Invariant 8); a fully
   *  idempotent re-run posts nothing and reports `false` (the default edge
   *  walk proceeds, byte-for-byte as if the verb were not declared). */
  async run(ctx: VerbCtx): Promise<boolean> {
    // the comments read from the node's PUBLISHED output (the output
    // contract's fact, Invariant 5) — the effect dispatch's context carries
    // identity only, so the node row is the one read model both dispatch
    // paths (the declarative wildcard and the panel verb door) share
    const node = await this.support.nodeByKey(ctx.flowId, ctx.nodeKey);
    const comments = commentsFromOutput(node.output ?? null);
    if (comments.length === 0) {
      throw await this.refuse(ctx, "the node's output carries no parseable review comments");
    }
    const cr = await this.facts.changeRequestFact(ctx.flowId);
    if (!cr) throw await this.refuse(ctx, 'no run has established a change request yet');

    const flowCtx = await this.ctxOf(ctx.flowId);
    const repoUrl = flowCtx.flow.repoUrl;
    if (!repoUrl) {
      throw new Error(`flow ${ctx.flowId} has no repo url. No git host to post review comments on`);
    }
    const host = await this.gitHosts.forRepo(repoUrl, flowCtx.flow.executionMode);
    const config = node.config ?? {};

    const style = configString(config, 'comment_style') === 'summary' ? 'summary' : 'inline';
    const maxComments = configNumber(config, 'max_comments', 0);
    const verdict = reviewVerdictOf(node.output ?? null);

    const [prev, deltas] = await Promise.all([
      this.support.latestArtifact(ctx.flowId, ARTIFACT_KIND.REVIEW, { nodeId: node.id }),
      this.support.artifactsOfKind(ctx.flowId, REVIEW_LEDGER_ARTIFACT_KIND, {
        nodeId: node.id,
        limit: REVIEW_LEDGER_READ_LIMIT,
      }),
    ]);
    const ledger = unionReviewLedger([prev?.meta, ...deltas.map(d => d.meta)]);

    // T17 #1: dedupe (posted + permanently failed) BEFORE the cap.
    const pending = pendingReviewComments(cr.mrIid, comments, style, ledger, maxComments);
    let recorded = 0;
    const persistDelta = async (delta: ReviewLedgerDelta): Promise<void> => {
      recorded++;
      await this.support.saveArtifact(
        node.id,
        ctx.flowId,
        REVIEW_LEDGER_ARTIFACT_KIND,
        JSON.stringify({ hash: delta.hash, state: delta.state }),
        {
          hash: delta.hash,
          state: delta.state,
          ...(delta.reason ? { reason: delta.reason } : {}),
          ...(delta.reconciled ? { reconciled: true } : {}),
          mrIid: cr.mrIid,
        }
      );
      if (delta.state === REVIEW_LEDGER_STATE.POSTED) ledger.posted.add(delta.hash);
      else ledger.failed.set(delta.hash, delta.reason ?? '');
    };

    const posted =
      style === 'summary'
        ? await this.postSummary(host, repoUrl, cr.mrIid, pending, persistDelta)
        : await this.postInline(host, repoUrl, cr.mrIid, pending, persistDelta, ctx);

    // The `review` artifact is the human-facing projection (content +
    // verdict + cumulative posted count); the hash ledger itself now lives
    // in the per-comment deltas above, so this write happens once per run.
    if (posted > 0 || recorded > 0) {
      const content = JSON.stringify({ comments, ...(verdict ? { verdict } : {}) });
      await this.support.saveArtifact(node.id, ctx.flowId, ARTIFACT_KIND.REVIEW, content, {
        posted: ledger.posted.size,
        mrIid: cr.mrIid,
        ...(cr.branchName ? { branchName: cr.branchName } : {}),
        ...(ledger.failed.size > 0 ? { failed: ledger.failed.size } : {}),
        ...(verdict ? { [REVIEW_VERDICT_META_KEY]: verdict } : {}),
      });
    }
    return posted > 0;
  }

  /** One summary note carrying every pending comment (the built-in's
   *  summary style): a single host call, one ledger delta per comment. */
  private async postSummary(
    host: GitHostService,
    repoUrl: string,
    mrIid: number,
    pending: readonly ReviewCommentItem[],
    persistDelta: (delta: ReviewLedgerDelta) => Promise<void>
  ): Promise<number> {
    if (pending.length === 0) return 0;
    const summary = pending
      .map(c => `- ${c.file ? `\`${c.file}${c.line ? `:${c.line}` : ''}\`. ` : ''}${c.body}`)
      .join('\n');
    await host.createComment(repoUrl, mrIid, `${REVIEW_NOTE_PREFIX}${summary}`);
    for (const c of pending) {
      await persistDelta({ hash: reviewCommentPostHash(mrIid, c, 'summary'), state: REVIEW_LEDGER_STATE.POSTED });
    }
    return pending.length;
  }

  /** The inline style (the built-in's default): reconcile against existing
   *  thread notes first (T17 #3), then one per-file comment per pending
   *  item; a comment without a file/line is a plain MR note. A permanently
   *  refused comment is recorded `failed`, emitted loudly, and skipped so
   *  later comments still post (T17 #2); a transient failure FAILS the
   *  dispatch and records nothing — deltas persisted after every earlier
   *  post make the retry resume exactly where this run stopped (the
   *  silent-MR-note-fallback lesson, step 05). */
  private async postInline(
    host: GitHostService,
    repoUrl: string,
    mrIid: number,
    pending: readonly ReviewCommentItem[],
    persistDelta: (delta: ReviewLedgerDelta) => Promise<void>,
    ctx: VerbCtx
  ): Promise<number> {
    const inlinePending = pending.filter(c => c.file?.trim() && typeof c.line === 'number' && c.line > 0);
    let reconciledHashes = new Set<string>();
    if (inlinePending.length > 0 && typeof host.listComments === 'function') {
      try {
        const existing = await host.listComments(repoUrl, mrIid);
        reconciledHashes = findReconciledInlineHashes(mrIid, inlinePending, existing);
      } catch (e: unknown) {
        const detail = e instanceof Error ? e.message : String(e);
        await this.events.emit(
          ctx.flowId,
          ctx.nodeKey,
          EVENT_KIND.LOG,
          `${ctx.nodeKey}: review reconcile skipped: listing MR thread notes failed (${detail}); falling back to the ledger alone`
        );
      }
    }
    for (const c of inlinePending) {
      const hash = reviewCommentPostHash(mrIid, c, 'inline');
      if (!reconciledHashes.has(hash)) continue;
      await persistDelta({ hash, state: REVIEW_LEDGER_STATE.POSTED, reconciled: true });
    }

    let inlineContext: Awaited<ReturnType<typeof inlineContextOf>> | null = null;
    let posted = 0;
    for (const c of pending) {
      const hash = reviewCommentPostHash(mrIid, c, 'inline');
      if (reconciledHashes.has(hash)) continue;
      const noteBody = `${REVIEW_NOTE_PREFIX}${c.body}`;
      const file = c.file?.trim();
      const line = c.line;
      const where = file && typeof line === 'number' && line > 0 ? `${file}:${line}` : 'MR note';
      try {
        if (file && typeof line === 'number' && line > 0) {
          inlineContext ??= await inlineContextOf(host, repoUrl, mrIid);
          await host.createInlineComment(repoUrl, mrIid, { path: file, line, body: noteBody }, inlineContext);
        } else {
          await host.createComment(repoUrl, mrIid, noteBody);
        }
      } catch (e: unknown) {
        const detail = e instanceof Error ? e.message : String(e);
        const message = `review comment on ${where} failed: ${detail}`;
        await this.events.emit(ctx.flowId, ctx.nodeKey, EVENT_KIND.ERROR, message);
        if (!isPermanentReviewPostFailure(e)) throw new Error(message);
        await persistDelta({ hash, state: REVIEW_LEDGER_STATE.FAILED, reason: detail });
        continue;
      }
      await persistDelta({ hash, state: REVIEW_LEDGER_STATE.POSTED });
      posted++;
    }
    return posted;
  }

  /** The loud refusal: the typed `effect_contract_violation` feed event
   *  naming the verb and the missing fact, attached to the dispatching node —
   *  the returned error is the caller's throw (the dispatcher refuses; no
   *  comment was ever posted). */
  private async refuse(ctx: VerbCtx, detail: string): Promise<EffectContractViolation> {
    const violation = new EffectContractViolation(this.verbId, FACT_KIND.CHANGE_REQUEST, detail);
    await this.events.emit(
      ctx.flowId,
      ctx.nodeKey,
      EVENT_KIND.EFFECT_CONTRACT_VIOLATION,
      `${ctx.nodeKey}: ${violation.message}`,
      { nodeKey: ctx.nodeKey, verb: this.verbId, fact: FACT_KIND.CHANGE_REQUEST }
    );
    return violation;
  }
}

/** The host position context one inline comment needs (the built-in's
 *  inlineContext shape): the MR's diff refs + the diff's file list, read
 *  once per run. */
const inlineContextOf = async (host: GitHostService, repoUrl: string, mrIid: number) => {
  const [changeRequest, changes] = await Promise.all([
    host.getChangeRequest(repoUrl, mrIid),
    host.getChanges(repoUrl, mrIid),
  ]);
  return { diffRefs: changeRequest.diffRefs, changes: changes.changes };
};

/** The review comments one verb run posts: the node's validated `comments`
 *  output when the output contract declares it, else the comment list parsed
 *  from the agent text the output carries (the built-in review node's parse,
 *  reused — one comment vocabulary, no drift). */
const commentsFromOutput = (output: Record<string, unknown> | null): ReviewCommentItem[] => {
  if (!output) return [];
  const declared = output['comments'];
  if (Array.isArray(declared)) {
    return declared.flatMap((item: unknown) => {
      const parsed = reviewCommentItemSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  }
  for (const value of Object.values(output)) {
    if (typeof value === 'string' && value.trim()) {
      const fromText = parseReviewComments(value);
      if (fromText.comments.length > 0) return fromText.comments;
    }
  }
  return [];
};
