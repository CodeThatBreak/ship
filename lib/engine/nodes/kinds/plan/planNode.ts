import 'server-only';

import { z } from 'zod';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RunCostSummary } from '../../../harness/types/runCostSummary';
import type { NodeRow } from '../../../../db/rows';
import { prompts } from '../../../prompts/promptLibrary';
import { AgentRunNode } from '../../shared/agentRunNode';
import { nodeRoles } from '../../shared/nodeRoles';
import {
  type ChatTurnOpts,
  type NodePromptPreview,
  type PromptPreviewParams,
} from '../../shared/nodeRoles/types/nodeRoles';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type RunOutcome } from '../../shared/types/runOutcome';
import type { NodeCapabilities } from '../../shared/capabilities';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import { RUN_STATUS } from '../../../constants/vocabulary';

import { DEFAULT_MCP_SOURCES, mcpSourcesSchema } from '../../../templates/schemas/mcpSources';
import { configString, mcpSourcesOf } from '../../../templates/nodeConfig';
import { PLAN_DATA_BLOCK_IDS } from './constants/dataBlocks';
import { agentRunner, type AgentRunner } from '../../../harness/harnessExports';
import { flowCtxHelper } from '../../shared/runContext';
import { type FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { type NodeSupport } from '../../shared/nodeSupport';
import { type NodeTriggerRun } from '../../shared/types/nodeTriggerRun';
import { nodeSupport } from '@/lib/composition/container';
import { PlanInput, PlanOutput } from './schema';
import { AgentOutputError, AGENT_OUTPUT_ERROR } from '../../shared/agent/outputError/outputErrorExports';
import { AgentReplySignal } from '../../shared/agent/replyEnvelope/replyEnvelopeExports';
import { firstViolation } from '../../shared/agent/outputError/utils/firstViolation';
import { RunSupersededError } from '../../../errors/runSupersededError';
import type { RecoveryResult } from '../../shared/types/recovery';
import { NODE_STATUS, type EngineNodeStatus } from '../../../constants/nodeStatus';
import { NODE_RUN_STATUS } from '../../../../../constants/flow';

import { PlanTurnKind } from './constants/planTurn';

import { PROMPT_KEYS } from './constants/promptKeys';
import { AGENT_CONFIG_FIELDS } from './constants/config/planConfigExports';
import { RETRYABLE_OUTPUT_ERRORS } from '../../shared/agentOutput/constants/agentOutput';
import { PLAN_CHAT_LABEL, planValidationFailedEvent, planValidationRefusalReply } from './constants/refine';
import { chatRevertStatusOf, resolvePlanTurnPreviousStatus } from './planRetryRevert';
import { inputWaitEvent } from '../../shared/utils/applyInputWait';

import { PlanStore } from './planStore';
import { PlanContextBlocks } from './planContext';
import { PlanPromptBuilder } from './planPrompt';
import { replayReplyEnvelope } from '../../shared/utils/replayReplyEnvelope';
import { PlanOutputContract } from './planContract';
import { PlanTriggerPlanner } from './planTriggerPlanner';
import { planBootstrapTurnInput } from './utils/bootstrapTurnInput';

import type { PlanRunArgs } from './types/planTypeExports';

/**
 * The Plan node (the chat's first-class node): a thin orchestrator over its
 * plan-domain collaborators — {@link PlanStore} (data + publish),
 * {@link PlanContextBlocks} ({{plan.context}} registry), {@link PlanPromptBuilder}
 * (whole-plan prompts) and {@link PlanOutputContract} (validation + bounded
 * retry + version publish). The class owns the declarative surface (identity,
 * config knobs, capabilities, previews) and the run/recover wiring; all
 * plan-domain behavior lives in the collaborators.
 *
 * The conversation surface is unified turns via {@link turn} (POST /chat).
 */
export class PlanNode extends AgentRunNode<PlanInput, PlanOutput> {
  readonly key = NODE_KEYS.PLAN;
  readonly label = 'Plan';
  readonly promptKeys = PROMPT_KEYS;
  /** the settings page's editable plan section (the other keys are run-time sub-templates) */
  override readonly promptSections = ['plan'] as const;
  readonly order = 10;
  override readonly edges = [[NODE_KEYS.BUILD, 'next']] as const;

  /** The plan is the chat's first-class node: composer-as-prompt mode, the
   *  pre-first-run prompt prefill, the send label, the panel title — the chat
   *  panel keys all of this off these capabilities (no node-key checks). */
  override readonly capabilities: NodeCapabilities = {
    refinable: true,
    chatMode: 'plan',
    promptNode: NODE_KEYS.PLAN,
    startLabel: 'Generate plan',
    panelTitle: 'Implementation plan',
  };

  /** Engine-dispatch metadata (§T3): the plan kind occupies the chain's plan
   *  role, and the "plan" artifact is the first-class resource the
   *  editor/approvals consume. Plan finalization (artifact acceptance + the
   *  edge advance) is the registered effect in `planFinalizer.ts`. */
  override readonly chainRole = NODE_KEYS.PLAN;
  override readonly resourceArtifacts = [NODE_KEYS.PLAN] as const;

  readonly inputSchema = PlanInput;
  readonly outputSchema = PlanOutput;

  /** Typed config knobs (defaults = today's behavior). */
  override readonly configSchema = z.object({
    /** user-editable prompt body (foldable per template/flow; the global overlay was removed) */
    prompt_body: z.string().optional(),
    /** ambient MCP servers for plan agent runs — defaults to ALL sources enabled */
    mcp_sources: mcpSourcesSchema.default(DEFAULT_MCP_SOURCES),
    /** run-data selection (run-data-selection.md §3.1): the plan prompt's excludable data-block ids — the shared enum the template's block ids come from */
    excluded_data_blocks: z.enum(PLAN_DATA_BLOCK_IDS).array().default([]),
  });

  override readonly configFields = AGENT_CONFIG_FIELDS;

  /** The plan-domain collaborators — built on the node's own support/runner/
   *  ctxHelper so tests overriding the node constructors get the same seams
   *  downstream (§3.1). */
  private readonly store: PlanStore;
  private readonly context: PlanContextBlocks;
  private readonly prompt: PlanPromptBuilder;
  private readonly contract: PlanOutputContract;
  private readonly triggerPlanner: PlanTriggerPlanner;

  constructor(
    support: NodeSupport = nodeSupport,
    runner: AgentRunner = agentRunner,
    ctxHelper: FlowContextHelper = flowCtxHelper
  ) {
    super(support, runner, ctxHelper);
    this.store = new PlanStore(support);
    this.context = new PlanContextBlocks(support, this.store, ctxHelper);
    this.prompt = new PlanPromptBuilder(ctxHelper, this.context);
    this.contract = new PlanOutputContract(support, this.store, runner, this.label);
    this.triggerPlanner = new PlanTriggerPlanner(support, this.prompt);
  }

  /**
   * The engine's auto-start path only (node-trigger-approval-split plan §9):
   * the triggerRuns-materialized prompt executes as the bootstrap pre-publish
   * turn through the SAME executor the chat first turn uses. Every other door
   * is closed by design — the chat rail dispatches through {@link turn} and
   * the manual Run boundary refuses the plan kind (`FlowManualRunService`),
   * so a non-auto input here means a caller bypassed both.
   */
  async run(ctx: FlowCtx, input: PlanInput, config: Record<string, unknown>): Promise<RunOutcome> {
    if (!input.autoStart) {
      throw new Error(
        'the plan node runs only from its triggerRuns-materialized auto-start input. Chat turns go through POST /api/flows/:id/chat'
      );
    }
    if (!input.prompt) {
      throw new Error('the plan auto-start input carries no materialized prompt');
    }
    const applied = await this.runPlanTurn(ctx, input.turnUserMessage ?? '', {
      turnKind: PlanTurnKind.PrePublish,
      label: PLAN_CHAT_LABEL,
      model: input.model,
      settingSources: mcpSourcesOf(config),
      prompt: input.prompt,
      previousStatus: input.previousStatus,
      autoStart: true,
    });
    if (applied.outcome) return applied.outcome;
    if (!applied.superseded) {
      // unreachable on the auto path (a reply-only auto turn holds at
      // `waiting` inside runPlanTurn) — fail loudly rather than fabricate
      // an outcome shape.
      throw new Error('the plan auto-start turn settled without an outcome or a supersede');
    }
    // superseded (cancel+retry mid-run): the successor owns the node —
    // answer quietly with the live row narrowed into NODE_RUN_STATUS
    // (the `waiting` fallback is the non-terminal hold; postTerminal reads
    // the live row, never this echo).
    const node = await this.node(ctx);
    const status = Object.values(NODE_RUN_STATUS).find(v => v === node.status) ?? NODE_RUN_STATUS.WAITING;
    return {
      status,
      output: {},
      event: 'plan auto-start superseded',
      reply: '',
    };
  }

  /**
   * The engine's trigger-materialized input (node-trigger-approval-split plan
   * §9): the initial plan prompt built by the chat first-turn builder
   * (`PlanPromptBuilder.whole`) from the flow's task context and the
   * configured `prompt_body` knob — the same body read the prompt preview
   * serves, so the preview and the auto start cannot drift.
   */
  override async triggerRuns(ctx: FlowCtx): Promise<NodeTriggerRun[]> {
    const node = await this.node(ctx);
    // the same preview-config merge the prompt preview serves — the body knob
    // AND the exclusion knob read one layering, so the auto start cannot drift
    // from the preview (run-data-selection.md §3.5)
    const config = await nodeRoles.previewConfig(this, node);
    const body = configString(config, 'prompt_body') ?? null;
    return this.triggerPlanner.triggerRuns(ctx, node, body, config);
  }

  override async chat(ctx: FlowCtx, content: string, model?: string): Promise<string> {
    return this.turn(ctx, content, { model });
  }

  /**
   * Unified plan send (docs/architecture/plan-unified-turns.md): pre-publish or
   * whole-plan turns through one envelope + apply path.
   */
  override async turn(ctx: FlowCtx, content: string, opts?: ChatTurnOpts): Promise<string> {
    const config = this.parseRunConfig(await this.nodeConfig(ctx));
    const node = await this.node(ctx);
    const model = opts?.model ?? null;
    const settingSources = mcpSourcesOf(config);

    const base = { model, settingSources, previousStatus: opts?.previousStatus ?? null } as const;

    const latest = await this.store.latestPlan(ctx.flow.id, node.id);
    if (!latest) {
      const bootstrapInput = planBootstrapTurnInput(content);

      return (
        await this.runPlanTurn(ctx, content, {
          ...base,
          turnKind: PlanTurnKind.PrePublish,
          label: PLAN_CHAT_LABEL,
          prompt: await this.prompt.whole(ctx, node, bootstrapInput, config),
        })
      ).reply;
    }

    return (
      await this.runPlanTurn(ctx, content, {
        ...base,
        turnKind: PlanTurnKind.Whole,
        label: PLAN_CHAT_LABEL,
        prompt: await this.prompt.refineTurn(ctx, content),
      })
    ).reply;
  }

  private async runPlanTurn(
    ctx: FlowCtx,
    content: string,
    opts: {
      turnKind: PlanTurnKind;
      label: string;
      model: string | null;
      settingSources: ReturnType<typeof mcpSourcesOf>;
      prompt: string;
      previousStatus: string | null;
      /** the auto-start (`run()`) door: a reply-only turn holds at `waiting` */
      autoStart?: boolean;
    }
  ): Promise<{ reply: string; outcome: RunOutcome | null; superseded?: boolean }> {
    const node = await this.node(ctx);
    // Engine `sendChat` passes pre-claim status (§T4 ChatTurnOpts). Otherwise
    // derive from the live row / recorded input (tests, retry replay).
    const priorInput = PlanInput.safeParse(node.input ?? {});
    // the pre-claim status, normalized onto a declared `chatRevert` target
    // (T13): an engine-passed pre-claim status is authoritative (T12), but
    // only its declared-candidate form may reach the revert — anything else
    // falls back to `pending` instead of throwing mid-turn.
    const previousStatus =
      opts.previousStatus != null
        ? chatRevertStatusOf(opts.previousStatus)
        : resolvePlanTurnPreviousStatus(node.status ?? 'pending', priorInput.success ? priorInput.data : null);
    const attemptId = node.attemptId;
    // One source of truth for the main agent id (step 05/T13): the runs
    // table via `lastAgentId` ONLY — the node-row `agent_id` mirror lags
    // the run row, so a follow-up never resumes off the mirror. The mirror
    // is still written for its readers.
    const followUpOnAgent = await this.support.lastAgentId(node.id);

    const args: PlanRunArgs = {
      label: opts.label,
      model: opts.model,
      settingSources: opts.settingSources,
      retryBudget: this.retryBudget,
    };

    const finalInputPrompt = PlanInput.parse({
      planTurnKind: opts.turnKind,
      turnUserMessage: content,
      previousStatus,
      prompt: opts.prompt,
    });

    await this.support.setNode(node.id, { input: JSON.stringify(finalInputPrompt) });

    // T13: the whole turn — the agent run, the contract apply and any
    // revert — sits under ONE superseded fence: a cancel+retry landing
    // anywhere in here answers quietly (like AgentRunNode/BgRunner) instead
    // of escaping to StageRunner's `stageError`, which would fail the
    // successor's attempt.
    let usage: RunCostSummary | undefined;
    // a superseded settle (the revert/hold fenced on a token that moved on)
    // answers quietly from EVERY call site — including inside the catch
    // below, where a throw would otherwise escape the turn entirely (T13)
    const settleQuiet = async (
      reply: string,
      patch?: Record<string, unknown>
    ): Promise<{ reply: string; outcome: RunOutcome | null; superseded?: boolean }> => {
      try {
        return await this.settleReplyOnly(ctx, node, attemptId, previousStatus, reply, {
          autoStart: opts.autoStart,
          usage,
          patch,
        });
      } catch (se: unknown) {
        if (se instanceof RunSupersededError) return { reply: '', outcome: null, superseded: true };
        throw se;
      }
    };
    try {
      const run = await this.runner.executeRun(
        ctx,
        node.id,
        () =>
          this.runner.startAgent(ctx, {
            prompt: opts.prompt,
            mode: 'plan',
            name: `${this.label} chat ${ctx.task.key}`,
            followUpOn: followUpOnAgent,
            model: args.model,
            settingSources: args.settingSources,
          }),
        args.label,
        { attemptId: attemptId ?? undefined }
      );
      const { result } = run;
      usage = run.usage;
      const applied = await this.contract.applyTurnResultWithRetry(
        ctx,
        node,
        opts.turnKind,
        content,
        result.result ?? '',
        args
      );

      const agentId = await this.support.lastAgentId(node.id);

      if (agentId) {
        await this.support.setNode(node.id, { agent_id: agentId });
      }

      if (applied.outcome) {
        await this.applyOutcome(ctx, this.withRunUsage(applied.outcome, usage), {
          fenceSuperseded: Boolean(attemptId),
          attemptId,
        });
        return { reply: applied.reply, outcome: applied.outcome };
      }
      // a reply-only turn (T13): on the auto-start path the reply is the
      // flow's answer-to-wait-for — hold durably at `waiting` (the hold
      // batch persists the assistant chat message); on a chat turn the
      // reply rides the caller's chat record, so the claim simply reverts
      // to the pre-claim status via the declared chatRevert transition.
      return await settleQuiet(applied.reply, agentId ? { agent_id: agentId } : {});
    } catch (e: unknown) {
      if (e instanceof RunSupersededError) {
        return { reply: '', outcome: null, superseded: true };
      }
      if (e instanceof AgentReplySignal) {
        // the bidirectional reply envelope (D10): the agent answered the
        // developer's question instead of producing the plan contract — the
        // turn settles reply-only and the message is the reply, like
        // agent_reported
        return await settleQuiet(e.reply.message);
      }
      if (e instanceof AgentOutputError && e.code === AGENT_OUTPUT_ERROR.AGENT_REPORTED) {
        return await settleQuiet(e.detail.reported?.reason ?? e.detail.message);
      }
      if (!(e instanceof AgentOutputError) || !RETRYABLE_OUTPUT_ERRORS.has(e.code)) throw e;
      const settled = await settleQuiet(planValidationRefusalReply(firstViolation(e)));
      if (!settled.superseded) {
        await this.support.emitLifecycle(ctx.flow.id, node.id, planValidationFailedEvent);
      }
      return settled;
    }
  }

  /**
   * Settle a turn that landed no plan (T13): the auto-start path holds the
   * node at `waiting` through the durable input hold — ONE batch persisting
   * the assistant reply to chat before any status moves — while a chat turn
   * reverts the claim to its pre-claim status (the chat caller records the
   * reply). A superseded settle throws {@link RunSupersededError} into the
   * caller's quiet catch.
   */
  private async settleReplyOnly(
    ctx: FlowCtx,
    node: NodeRow,
    attemptId: string | null,
    previousStatus: EngineNodeStatus,
    reply: string,
    opts: { autoStart?: boolean; usage?: RunCostSummary; patch?: Record<string, unknown> }
  ): Promise<{ reply: string; outcome: RunOutcome | null }> {
    if (opts.autoStart) {
      const waiting: RunOutcome = {
        status: NODE_RUN_STATUS.WAITING,
        output: {},
        event: inputWaitEvent(this.label),
        reply,
      };
      const outcome = await this.applyOutcome(ctx, this.withRunUsage(waiting, opts.usage), {
        fenceSuperseded: Boolean(attemptId),
        attemptId,
      });
      return { reply, outcome };
    }
    await this.revertChat(ctx, node, attemptId, previousStatus, opts.patch ?? {});
    return { reply, outcome: null };
  }

  /**
   * Revert a claimed node to its pre-claim status through the declared
   * `chatRevert` transition — fenced by the attempt token when this run
   * holds one, from-set fenced otherwise. The engine's chat claim owns the
   * `running` state this undo (step 02, Invariant 1: never a raw write).
   */
  private async revertChat(
    ctx: FlowCtx,
    node: NodeRow,
    attemptId: string | null,
    toStatus: EngineNodeStatus,
    patch: Record<string, unknown> = {}
  ): Promise<void> {
    if (attemptId) {
      await this.support.applyTransitionFenced({
        flowId: ctx.flow.id,
        nodeKey: node.nodeKey,
        nodeId: node.id,
        attemptId,
        key: 'chatRevert',
        toStatus,
        patch,
      });
    } else {
      await this.support.applyTransition(ctx.flow.id, node.nodeKey, 'chatRevert', { toStatus, patch });
    }
  }

  async recover(ctx: FlowCtx, node: NodeRow, result: AgentRunResult, note: string): Promise<RecoveryResult> {
    if (result.status !== RUN_STATUS.FINISHED) {
      return { kind: 'manual', reason: `the plan run ended with ${result.status}` };
    }

    let recorded: PlanInput;
    try {
      recorded = this.inputSchema.parse(node.input ?? {});
    } catch (e: unknown) {
      return {
        kind: 'manual',
        reason: `the recorded plan turn input is unparseable: ${e instanceof Error ? e.message : String(e)}`,
      };
    }

    if (!recorded.planTurnKind) {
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
      return { kind: 'manual', reason: 'the recorded input has no plan turn to replay' };
    }

    try {
      const applied = await this.contract.applyTurnResult(
        ctx,
        node,
        recorded.planTurnKind,
        recorded.turnUserMessage ?? '',
        result.result ?? ''
      );
      if (applied.outcome) {
        await this.applyOutcome(ctx, applied.outcome, {
          note: `recovered: ${note}`,
          fenceSuperseded: node.attemptId != null,
          attemptId: node.attemptId,
        });
      } else {
        // reply-only recovered turn: revert through the declared chatRevert
        // (target normalized onto the row's declared to-set, T13)
        const previousStatus = chatRevertStatusOf(recorded.previousStatus ?? NODE_STATUS.AWAITING_APPROVAL);
        const agentId = await this.support.lastAgentId(node.id);
        await this.revertChat(
          ctx,
          node,
          // T05: fence the recovered revert on the snapshot attempt, never null
          node.attemptId,
          previousStatus,
          agentId ? { agent_id: agentId } : {}
        );
        await this.support.emitLifecycle(ctx.flow.id, node.id, `recovered: ${note} (reply-only turn)`);
      }
      return { kind: 'recovered' };
    } catch (e: unknown) {
      return {
        kind: 'manual',
        reason: `replaying the recorded plan turn failed: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }

  // ── prompt previews (used by the prompt route) ────────────────────────────

  /**
   * Live prompt preview (verbatim from the route's former plan case): the
   * plan body (config knob or default) with the ticket vars. Refinements are
   * conversation turns (`chat()`), so this always serves the `plan` template.
   */
  async previewPrompt(
    ctx: FlowCtx,
    node: NodeRow | null,
    _params: PromptPreviewParams
  ): Promise<NodePromptPreview | null> {
    void _params;
    // one merged config read serves both the body knob and the exclusion knob
    // (run-data-selection.md §3.5: preview == run per identical vars)
    const config = await nodeRoles.previewConfig(this, node);
    const configBody = configString(config, 'prompt_body') ?? null;
    const asm = prompts.assemblePrompt(
      NODE_KEYS.PLAN,
      {
        ...this.ctxHelper.taskPromptVars(ctx),
        // run data assembled per turn — the preview's plan.context slot stays
        // empty (it renders as "" here)
      },
      { body: configBody, config }
    );
    return { templateKey: NODE_KEYS.PLAN, configBody, assembly: asm };
  }
}
