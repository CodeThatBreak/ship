import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import { z } from 'zod';
import {
  gitHostRegistry,
  type ChangeRequest,
  type ChangeRequestDiffs,
  type GitHostResolver,
  type GitHostService,
} from '../../../ports/gitHost';
import { prompts } from '../../../prompts/promptLibrary';
import { RUN_STATUS } from '../../../constants/vocabulary';
import { untrustedData } from '../../../prompts/untrustedData';
import { REVIEW_DIFF_CAP } from '../../../prompts/caps';
import { buildReviewPromptVars, previewReviewPrompt, reviewDevMessage } from './reviewPromptContext';
import { AgentRunNode } from '../../shared/agentRunNode';
import { nodeRoles } from '../../shared/nodeRoles';
import { nodeSupport } from '../../../../composition/container';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type NodePromptPreview, type PromptPreviewParams } from '../../shared/nodeRoles/types/nodeRoles';
import { type RunOutcome } from '../../shared/types/runOutcome';
import type { RecoveryResult } from '../../shared/types/recovery';
import { EVENT_KIND } from '../../../constants/vocabulary';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { NodeCapabilities } from '../../shared/capabilities';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import type { ConfigField } from '../../../templates/nodeConfig';
import { mcpSourcesSchema } from '../../../templates/schemas/mcpSources';
import { configNumber, configString, mcpSourcesOf, mcpSourceConfigFields } from '../../../templates/nodeConfig';
import { mrTargetResolver } from '../../shared/mrTargetResolver';
import { ReviewConsumes, ReviewInput, ReviewOutput } from './schema';
import { isMrClosed } from '../resolve/constants/mrStates';
import {
  REVIEW_NOTE_PREFIX,
  findReconciledInlineHashes,
  isPermanentReviewPostFailure,
  parseReviewComments,
  pendingReviewComments,
  reviewCommentPostHash,
  unionReviewLedger,
  type ReviewLedgerDelta,
} from './reviewComments';
import {
  REVIEW_LEDGER_ARTIFACT_KIND,
  REVIEW_LEDGER_READ_LIMIT,
  REVIEW_LEDGER_STATE,
} from './constants/ledger';
import { mrStateGateOutcome } from './utils/mrStateGateOutcome';
import { REVIEW_CHAT_HINT } from './constants/chatHint';
import { REVIEW_DATA_BLOCK_IDS } from './constants/dataBlocks';
import { replayReplyEnvelope } from '../../shared/utils/replayReplyEnvelope';

/** The review kind's node definition (§T3 chain review role, §T4 refinable): runs the AI review of the MR diff and declares the contract/config below. Definition only — execution lives in AgentRunNode + the kind's collaborators; this class never writes status directly. */
export class ReviewNode extends AgentRunNode<ReviewInput, ReviewOutput> {
  readonly key = NODE_KEYS.REVIEW;
  readonly label = 'Review';
  /** §T4: chat messages refine the review — re-run with them as extra focus.
   *  The first turn before a run is the review prompt itself (composer-as-prompt,
   *  plan's precedent): it carries the prompt body, later ones the extra focus. */
  override readonly capabilities: NodeCapabilities = {
    panelTitle: 'AI review',
    refinable: true,
    promptNode: NODE_KEYS.REVIEW,
    startLabel: 'Run AI review',
  };
  /** Engine-dispatch metadata (§T3): the review kind occupies the chain's review role. */
  override readonly chainRole = NODE_KEYS.REVIEW;
  readonly promptKeys = [NODE_KEYS.REVIEW] as const;
  override readonly promptSections = [NODE_KEYS.REVIEW] as const;
  readonly order = 40;
  override readonly edges = [[NODE_KEYS.RESOLVE, 'next']] as const;

  readonly inputSchema = ReviewInput;
  readonly outputSchema = ReviewOutput;
  override readonly consumes = ReviewConsumes;
  /** validation-only: the review's posting path has no feedback turn — the
   *  first contract miss (or empty reply) is a failed node, retried manually */
  override readonly retryBudget = 0;

  /** Typed config knobs (defaults = today's behavior). */
  override readonly configSchema = z.object({
    prompt_body: z.string().optional(),
    /** cap the number of posted comments (0 = unlimited) */
    max_comments: z.number().int().min(0).default(0),
    /** inline per-file comments (today) or a single summary note */
    comment_style: z.enum(['inline', 'summary']).default('inline'),
    /** ambient MCP servers for agent runs (Cursor local.settingSources) */
    mcp_sources: mcpSourcesSchema,
    /** run-data selection (run-data-selection.md §3.1): the review prompt's excludable data-block ids — the shared enum the template's block ids come from */
    excluded_data_blocks: z.enum(REVIEW_DATA_BLOCK_IDS).array().default([]),
  });
  override readonly configFields = [
    {
      key: 'prompt_body',
      label: 'Prompt body',
      type: 'text',
      help: 'User-editable prompt body; internal contracts re-appended automatically.',
    },
    { key: 'max_comments', label: 'Max comments', type: 'number', help: 'Cap on posted comments (0 = unlimited).' },
    {
      key: 'comment_style',
      label: 'Comment style',
      type: 'select',
      options: [
        { value: 'inline', label: 'Inline' },
        { value: 'summary', label: 'Summary' },
      ],
      help: 'Inline per-file comments or one summary note.',
    },
    ...mcpSourceConfigFields,
  ] as const satisfies readonly ConfigField[];

  private readonly gitHosts: GitHostResolver;

  constructor(
    support: NodeSupport = nodeSupport,
    runner?: AgentRunner,
    ctxHelper: FlowContextHelper = flowCtxHelper,
    gitHosts: GitHostResolver = gitHostRegistry
  ) {
    super(support, runner, ctxHelper);
    this.gitHosts = gitHosts;
  }

  /** Resolve the MR (iid + git branch) for this review — per-branch or flow-level. */
  async resolveMr(ctx: FlowCtx, branchName?: string | null): Promise<{ mrIid: number; mrBranch: string | null }> {
    return mrTargetResolver.resolve(ctx, branchName);
  }

  /**
   * Live prompt preview (verbatim from the route's former review case). The
   * diff and base ref are run data — fetched at run time, so the preview
   * shows the contract/rules + ticket context with empty `{{mr.diff}}` /
   * `{{mr.baseRef}}` slots, and evaluates the exclusion knob from the node's
   * config exactly like the run does (run-data-selection.md §3.5).
   */
  async previewPrompt(
    ctx: FlowCtx,
    node: NodeRow | null,
    params: PromptPreviewParams
  ): Promise<NodePromptPreview | null> {
    // one merged config read serves both the body knob and the exclusion knob
    // (run-data-selection.md §3.5: preview == run per identical vars)
    const config = await nodeRoles.previewConfig(this, node);
    const configBody = configString(config, 'prompt_body') ?? null;
    const asm = previewReviewPrompt(ctx, this.ctxHelper, params, { body: configBody, config });
    return { templateKey: NODE_KEYS.REVIEW, configBody, assembly: asm };
  }

  async run(ctx: FlowCtx, input: ReviewInput, config: Record<string, unknown>): Promise<RunOutcome> {
    // the prompt-body knob folds into the per-run prompt override path
    if (!input.prompt) {
      const body = configString(config, 'prompt_body');
      if (body) input = { ...input, prompt: body, promptIsBody: true } as ReviewInput;
    }

    const node = await this.node(ctx);

    const { mrIid, mrBranch } = await this.resolveMr(ctx, input.branchName);
    const repoUrl = ctx.flow.repoUrl ?? '';
    const host = await this.gitHosts.forRepo(repoUrl, ctx.flow.executionMode);

    // D1: the CR is read BEFORE the diff (the inline path needs its diffRefs
    // anyway) so the MR-state gate is free — a merged/closed MR is a terminal
    // `done` with ZERO agent spend (resolve F-R13); shaping: mrStateGateOutcome.
    const changeRequest = await host.getChangeRequest(repoUrl, mrIid);
    if (isMrClosed(changeRequest.state)) {
      // T05: fence the MR-state terminal on this run's captured attempt
      return await this.applyOutcome(
        ctx,
        mrStateGateOutcome(mrIid, input.branchName, o => this.outputSchema.parse(o)),
        { fenceSuperseded: node.attemptId != null, attemptId: node.attemptId }
      );
    }

    const changes = await host.getChanges(repoUrl, mrIid);
    const rawDiff = changes.changes.map(c => `--- ${c.oldPath}\n+++ ${c.newPath}\n${c.diff}`).join('\n');
    // untrusted host content rides the shared fence (cap value unchanged);
    // a cap that bites is loud in-prompt AND logged once here
    const diff = rawDiff ? untrustedData({ source: 'MR diff', text: rawDiff, cap: REVIEW_DIFF_CAP }) : null;
    if (diff?.truncated) {
      await this.support.emit(
        ctx.flow.id,
        node.id,
        EVENT_KIND.LOG,
        `MR diff truncated to ${REVIEW_DIFF_CAP} of ${diff.originalLength} characters. The source material was capped`
      );
    }
    const diffText = diff?.text ?? '';

    const truncatedNote = changes.truncated
      ? 'Note: the MR diff from GitLab was truncated (large change set). Review what is present and call out that the diff may be incomplete.\n'
      : '';
    const instructions = [truncatedNote, reviewDevMessage(input.instructions)].filter(Boolean).join('');
    const label = input.branchName ? `review (${input.branchName})` : 'review';
    // one vars object for both assembly paths — the task fields, the
    // developer's extra focus (`dev.message`) and the diff run data are the
    // canonical registry vars (`vars/promptVars.ts`); built by the kind's
    // shared context builder (reviewPromptContext.ts, §3.3)
    const reviewVars = buildReviewPromptVars(ctx, this.ctxHelper, {
      devMessage: instructions,
      diff: diffText,
      // run data like the diff: the MR's target branch (non-null on
      // `ChangeRequest`), the ref to diff against when the agent derives
      // changes from the repository
      baseRef: changeRequest.targetBranch,
    });

    // byte-parity rule (I7): the internal-block whitespace is normalized inside
    // PromptLibrary — no per-node collapse here, preview and run stay identical
    const prompt = input.prompt
      ? input.promptIsBody
        ? // user edited the body only — re-attach the internal instructions + diff
          prompts.assemblePrompt(NODE_KEYS.REVIEW, reviewVars, { body: input.prompt, config }).final
        : input.prompt
      : prompts.resolve(NODE_KEYS.REVIEW, reviewVars, undefined, { config });

    return this.execute(ctx, {
      input: { ...input, prompt },
      prompt,
      agent: {
        mode: 'agent',
        name: `${label} ${ctx.task.key}`,
        startingRef: mrBranch ?? undefined,
        model: input.model,
        settingSources: mcpSourcesOf(config),
      },
      label,
      finalize: async result =>
        this.reviewOutcome(ctx, node, result, input, config, {
          repoUrl,
          mrIid,
          host,
          changes,
          changeRequest,
        }),
    });
  }

  /**
   * The finalize pipeline shared by the live run and restart recovery: parse
   * the agent's comment list (empty or unparseable output is a FAILED node —
   * missing output is a first-class state, never a silent done-with-0; a valid
   * `[]` is the contract's "no findings" answer and completes with 0 comments),
   * post the comments through the delta ledger (idempotent — a recovery
   * re-run posts only what the ledger does not hold, after reconciling
   * inline comments against the MR's existing thread notes), and build the
   * outcome.
   */
  private async reviewOutcome(
    ctx: FlowCtx,
    node: NodeRow,
    result: AgentRunResult,
    input: ReviewInput,
    config: Record<string, unknown>,
    hostCtx: {
      repoUrl: string;
      mrIid: number;
      host: GitHostService;
      changes: ChangeRequestDiffs;
      changeRequest: ChangeRequest;
    }
  ): Promise<RunOutcome> {
    const { repoUrl, mrIid, host, changes, changeRequest } = hostCtx;
    const parsed = parseReviewComments(result.result ?? '');
    if (parsed.warning) {
      // step 05: empty or unparseable output is a failed node — the agent
      // produced no reviewable result; publishing `done` with 0 comments
      // fabricated a success. A valid `[]` carries no warning: it is a clean
      // review with no findings and completes below with `comments: 0`.
      await this.support.emit(ctx.flow.id, node.id, 'log', parsed.warning);
      const message = parsed.warning;
      return {
        status: 'failed' as const,
        output: this.outputSchema.parse({ comments: 0, branchName: input.branchName ?? undefined }),
        artifact: {
          kind: 'review',
          content: result.result ?? '',
          meta: { posted: 0, branchName: input.branchName ?? undefined, mrIid },
        },
        event: message,
        eventData: { error: message },
        reply: message,
      };
    }

    const commentStyle = configString(config, 'comment_style') === 'summary' ? 'summary' : 'inline';
    const maxComments = configNumber(config, 'max_comments', 0);

    // T17 ledger: the union of the legacy full-array ledger on the latest
    // `review` artifact and every O(1) `review_ledger` delta for this node.
    // Deltas are written per recorded comment — no growing array is ever
    // rewritten (the old per-post full-artifact writes were O(N^2) bytes).
    const [prevArt, ledgerDeltas] = await Promise.all([
      this.support.latestArtifact(ctx.flow.id, 'review', { nodeId: node.id }),
      // typeof-guarded: minimal support stubs (tests) may not carry the
      // multi-artifact read; production NodeSupport always does
      typeof this.support.artifactsOfKind === 'function'
        ? this.support.artifactsOfKind(ctx.flow.id, REVIEW_LEDGER_ARTIFACT_KIND, {
            nodeId: node.id,
            limit: REVIEW_LEDGER_READ_LIMIT,
          })
        : Promise.resolve([]),
    ]);
    const ledger = unionReviewLedger([prevArt?.meta, ...ledgerDeltas.map(d => d.meta)]);
    const persistDelta = async (delta: ReviewLedgerDelta): Promise<void> => {
      await this.support.saveArtifact(
        node.id,
        ctx.flow.id,
        REVIEW_LEDGER_ARTIFACT_KIND,
        JSON.stringify({ hash: delta.hash, state: delta.state }),
        {
          hash: delta.hash,
          state: delta.state,
          ...(delta.reason ? { reason: delta.reason } : {}),
          ...(delta.reconciled ? { reconciled: true } : {}),
          mrIid,
          branchName: input.branchName ?? undefined,
        }
      );
      if (delta.state === REVIEW_LEDGER_STATE.POSTED) ledger.posted.add(delta.hash);
      else ledger.failed.set(delta.hash, delta.reason ?? '');
    };

    // T17 #1: dedupe against the ledger (posted AND permanently failed)
    // BEFORE the max_comments cap — posted comments no longer consume it.
    const pending = pendingReviewComments(mrIid, parsed.comments, commentStyle, ledger, maxComments);
    const previouslyFailed = parsed.comments.filter(c =>
      ledger.failed.has(reviewCommentPostHash(mrIid, c, commentStyle))
    ).length;

    let posted = 0;
    let reconciled = 0;
    let skippedFailed = 0;

    /** The transient-failure terminal: the comment is NOT recorded, so a
     *  retry re-attempts it (and everything after it); deltas already
     *  persisted make that retry resume where this run stopped. */
    const transientFailure = async (message: string, detail: string): Promise<RunOutcome> => {
      await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.ERROR, message);
      return {
        status: 'failed' as const,
        output: this.outputSchema.parse({ comments: posted, branchName: input.branchName ?? undefined }),
        artifact: {
          kind: 'review',
          content: result.result ?? '',
          meta: {
            posted,
            ...(skippedFailed > 0 ? { failed: skippedFailed } : {}),
            mrIid,
            branchName: input.branchName ?? undefined,
          },
        },
        event: message,
        eventData: { error: detail },
        reply: message,
      };
    };

    if (commentStyle === 'summary') {
      if (pending.length > 0) {
        const summary = pending
          .map(c => `- ${c.file ? `\`${c.file}${c.line ? `:${c.line}` : ''}\`. ` : ''}${c.body}`)
          .join('\n');
        await host.createComment(repoUrl, mrIid, `${REVIEW_NOTE_PREFIX}${summary}`);
        for (const c of pending) {
          await persistDelta({ hash: reviewCommentPostHash(mrIid, c, 'summary'), state: REVIEW_LEDGER_STATE.POSTED });
        }
        posted = pending.length;
      }
    } else {
      const inlineContext = {
        diffRefs: changeRequest.diffRefs,
        changes: changes.changes,
      };

      // T17 #3 reconcile: a crash between a host post landing and its delta
      // persisting must not double-post. Before posting, match pending
      // inline comments against the MR's existing thread notes (exact
      // body+path+line); matches are recorded as posted without re-posting.
      // Best-effort: an unlistable host (or a stub without the port method)
      // degrades to the ledger alone, loudly. Plain notes never surface
      // through the discussions listing, so the plain-note path keeps a
      // one-comment crash window — documented, not hidden.
      const inlinePending = pending.filter(c => c.file?.trim() && typeof c.line === 'number' && c.line > 0);
      let reconciledHashes = new Set<string>();
      if (inlinePending.length > 0 && typeof host.listComments === 'function') {
        try {
          const existing = await host.listComments(repoUrl, mrIid);
          reconciledHashes = findReconciledInlineHashes(mrIid, inlinePending, existing);
        } catch (e: unknown) {
          const detail = e instanceof Error ? e.message : String(e);
          await this.support.emit(
            ctx.flow.id,
            node.id,
            EVENT_KIND.LOG,
            `review reconcile skipped: listing MR thread notes failed (${detail}); falling back to the ledger alone`
          );
        }
      }
      for (const c of inlinePending) {
        const hash = reviewCommentPostHash(mrIid, c, 'inline');
        if (!reconciledHashes.has(hash)) continue;
        await persistDelta({ hash, state: REVIEW_LEDGER_STATE.POSTED, reconciled: true });
        reconciled++;
      }

      for (const c of pending) {
        const hash = reviewCommentPostHash(mrIid, c, 'inline');
        if (reconciledHashes.has(hash)) continue;
        const noteBody = `${REVIEW_NOTE_PREFIX}${c.body}`;
        const file = c.file?.trim();
        const line = c.line;
        const where = file && typeof line === 'number' && line > 0 ? `${file}:${line}` : 'MR note';
        try {
          if (file && typeof line === 'number' && line > 0) {
            await host.createInlineComment(repoUrl, mrIid, { path: file, line, body: noteBody }, inlineContext);
          } else {
            await host.createComment(repoUrl, mrIid, noteBody);
          }
        } catch (e: unknown) {
          const detail = e instanceof Error ? e.message : String(e);
          const message = `review comment on ${where} failed: ${detail}`;
          if (!isPermanentReviewPostFailure(e)) {
            // Transient (5xx/timeout/auth): fail the node; nothing is
            // recorded for this hash, so the retry re-attempts it.
            return await transientFailure(message, detail);
          }
          // T17 #2 poisoned comment: the host will refuse this comment
          // identically forever. Record it failed (with the reason) so
          // retries skip it instead of wedging on it, emit loudly, and
          // CONTINUE with the later comments. Step 05's lesson still
          // holds: no silent wrong-place fallback — the comment is
          // skipped and counted, never relocated.
          await persistDelta({ hash, state: REVIEW_LEDGER_STATE.FAILED, reason: detail });
          skippedFailed++;
          await this.support.emit(
            ctx.flow.id,
            node.id,
            EVENT_KIND.ERROR,
            `${message} — recorded as failed and skipped; later comments continue`
          );
          continue;
        }
        await persistDelta({ hash, state: REVIEW_LEDGER_STATE.POSTED });
        posted++;
      }
    }

    const skippedNote = [
      reconciled > 0 ? `${reconciled} already on the MR (reconciled)` : null,
      skippedFailed + previouslyFailed > 0
        ? `${skippedFailed + previouslyFailed} skipped (unpostable, recorded failed)`
        : null,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      status: 'done' as const,
      output: this.outputSchema.parse({ comments: posted, branchName: input.branchName ?? undefined }),
      artifact: {
        kind: 'review',
        content: result.result ?? '',
        meta: {
          posted,
          ...(skippedFailed + previouslyFailed > 0 ? { failed: skippedFailed + previouslyFailed } : {}),
          mrIid,
          branchName: input.branchName ?? undefined,
        },
      },
      event: `review complete${input.branchName ? ` (${input.branchName})` : ''}: ${posted} comment(s) posted${skippedNote ? `, ${skippedNote}` : ''}`,
      reply: result.result ?? `Posted ${posted} comment(s).`,
    };
  }

  /** Chat maps the message onto the node's guidance field (§T4b recipe). */
  protected override chatInput(content: string, model?: string): Record<string, unknown> {
    return { instructions: content, model: model ?? null };
  }

  /**
   * The first turn on a never-run node runs the review with the message as
   * the prompt body (the shape the retired prompt modal produced); turns
   * after a run are the `instructions` refine. B2: the first turn probes the
   * resolver BEFORE running — an unresolvable MR target answers with the
   * levers hint instead of the resolver's throw (the `sendChat` claim reverts
   * through `chatRevert`, no run, no 500; the unnamed fallback is DB-only, so
   * the probe never contacts the host).
   */
  override async chat(ctx: FlowCtx, content: string, model?: string): Promise<string> {
    if (this.isFirstTurn(await this.node(ctx), ctx.turnClaim?.previousStatus)) {
      try {
        await mrTargetResolver.resolve(ctx, null);
      } catch {
        await this.revertClaimedTurn(ctx);
        return REVIEW_CHAT_HINT;
      }
      const outcome = await this.run(
        ctx,
        ReviewInput.parse({ prompt: content, promptIsBody: true, model: model ?? null }),
        await this.nodeConfig(ctx)
      );
      return outcome.reply;
    }
    return super.chat(ctx, content, model);
  }

  /**
   * Restart recovery re-runs the posting path against the recorded agent
   * result — the delta ledger (one O(1) artifact per recorded comment)
   * makes it idempotent, so a crash mid-posting resumes exactly where the
   * run stopped instead of always declining. Post + ledger are still two
   * writes (host I/O never joins a DB transaction, Invariant 7); the crash
   * window between them is closed for inline comments by reconcile —
   * pending inline comments are matched against the MR's existing thread
   * notes before re-posting (T17 #3). Plain/summary notes cannot be listed
   * that way, so a crash in that narrow window can still double-post one
   * plain note on recovery — a documented residual, not exactly-once.
   */
  async recover(ctx: FlowCtx, node: NodeRow, result: AgentRunResult, note: string): Promise<RecoveryResult> {
    if (result.status !== RUN_STATUS.FINISHED) {
      return { kind: 'manual', reason: `the review run ended with ${result.status}` };
    }
    // R5: the restart window between agent-finish and the hold transition — a recorded reply replays the hold, never manual.
    const replayed = await replayReplyEnvelope({
      applyOutcome: (c, o, opts) => this.applyOutcome(c, o, opts),
      ctx,
      node,
      result,
      note: `recovered: ${note}`,
      label: this.label,
    });
    if (replayed) return replayed;
    try {
      const input = ReviewInput.parse(node.input ?? {});
      const config = await this.nodeConfig(ctx);
      const { mrIid } = await this.resolveMr(ctx, input.branchName);
      const repoUrl = ctx.flow.repoUrl ?? '';
      const host = await this.gitHosts.forRepo(repoUrl, ctx.flow.executionMode);
      const changes = await host.getChanges(repoUrl, mrIid);
      const changeRequest = await host.getChangeRequest(repoUrl, mrIid);
      const outcome = await this.reviewOutcome(ctx, node, result, input, config, {
        repoUrl,
        mrIid,
        host,
        changes,
        changeRequest,
      });
      await this.applyOutcome(ctx, outcome, {
        note: `recovered: ${note}`,
        fenceSuperseded: node.attemptId != null,
        attemptId: node.attemptId,
      });
      return { kind: 'recovered' };
    } catch (e: unknown) {
      return {
        kind: 'manual',
        reason: `re-running the review posting failed: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }
}
