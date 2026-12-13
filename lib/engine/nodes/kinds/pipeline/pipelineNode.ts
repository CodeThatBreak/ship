import 'server-only';

import { z } from 'zod';
import type { NodeRow } from '../../../../db/rows';
import { gitHostRegistry, type GitHostResolver } from '../../../ports/gitHost';
import { prompts } from '../../../prompts/promptLibrary';
import { AgentRunNode } from '../../shared/agentRunNode';
import { nodeRoles } from '../../shared/nodeRoles';
import { nodeSupport } from '../../../../composition/container';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type NodePromptPreview, type PromptPreviewParams } from '../../shared/nodeRoles/types/nodeRoles';
import { type RunOutcome } from '../../shared/types/runOutcome';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { mrTargetResolver } from '../../shared/mrTargetResolver';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { NodeCapabilities } from '../../shared/capabilities';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import { configString } from '../../../templates/nodeConfig';
import { PIPELINE_CONFIG_FIELDS } from '@/modules/pipelineConfig/constants/pipelineConfig';
import { PipelineConfigSchema } from '@/modules/pipelineConfig/schemas';
import { PIPELINE_DATA_BLOCK_IDS } from './constants/dataBlocks';
import { PipelineConsumes, PipelineInput, PipelineOutput } from './schema';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import type { GateProgress } from './types/gateProgress';
import { GateFixRunner } from './gateFixRunner';
import { GateProgressStore } from './gateProgressStore';
import { GateWaitLoop } from './gateWaitLoop';
import { FIX_PROMPT_KEY, GATE_RECOVERY_MAX_POLLS } from './constants/waiting';
import { GateRecoveryBoundReachedError } from './gateRecoveryBoundReachedError';
import { PIPELINE_CHAT_HINT } from './constants/chatHint';
import { fixCheckoutInstruction } from './utils/fixInstructions';

/**
 * PipelineNode — the CI gate between code changes and review (the thin def
 * half of the step-05 decomposition): triggerRuns-less; `run` folds the
 * prompt-body knob, records the input, and drives the {@link GateWaitLoop}
 * with a fresh progress snapshot; `recover` re-enters the SAME loop from the
 * durable {@link GateProgress} snapshot (step 05, Invariant 9) instead of
 * failing the node. The loop owns the polling/supersede/manual-play rules;
 * {@link GateFixRunner} owns the fix-agent runs; {@link GateProgressStore}
 * owns the durable state.
 */
export class PipelineNode extends AgentRunNode<PipelineInput, PipelineOutput> {
  readonly key = NODE_KEYS.PIPELINE;
  readonly label = 'Pipeline';
  /** §T4: chat messages ride the gate rerun as developer guidance; the first
   *  turn on a never-run gate carries the fix-run prompt body (composer-as-
   *  prompt, plan's precedent). */
  override readonly capabilities: NodeCapabilities = {
    panelTitle: 'CI pipeline',
    refinable: true,
    promptNode: NODE_KEYS.PIPELINE,
    startLabel: 'Run pipeline',
  };
  /** Engine-dispatch metadata (§T3): consumers (the CI gate) wait on the
   *  pipeline event source — gate lookups route through this, not a literal. */
  override readonly waitForKind = NODE_KEYS.PIPELINE;
  readonly promptKeys = [FIX_PROMPT_KEY] as const;
  override readonly promptSections = [FIX_PROMPT_KEY] as const;
  readonly order = 25;
  override readonly edges = [[NODE_KEYS.REVIEW, 'next']] as const;

  readonly inputSchema = PipelineInput;
  readonly outputSchema = PipelineOutput;
  override readonly consumes = PipelineConsumes;

  /** Typed config knobs shared with the template editor and run panel. The
   *  exclusion knob extends the shared (client-safe) pipeline schema HERE —
   *  the enum imports the kind's dataBlocks ids, so the schema and the
   *  template cannot drift while `modules/pipelineConfig` stays importable
   *  from client code (run-data-selection.md §3.1). */
  override readonly configSchema = PipelineConfigSchema.extend({
    excluded_data_blocks: z.enum(PIPELINE_DATA_BLOCK_IDS).array().default([]),
  });
  override readonly configFields = [...PIPELINE_CONFIG_FIELDS];

  private readonly waitLoop: GateWaitLoop;
  private readonly progressStore: GateProgressStore;

  constructor(
    support: NodeSupport = nodeSupport,
    runner?: AgentRunner,
    ctxHelper: FlowContextHelper = flowCtxHelper,
    gitHosts: GitHostResolver = gitHostRegistry,
    /** test seam: milliseconds-scale poll/timeout for the wait loop (step 05) */
    timing: { pollMs?: number; timeoutMin?: number } = {}
  ) {
    super(support, runner, ctxHelper);
    this.progressStore = new GateProgressStore(support);
    this.waitLoop = new GateWaitLoop(
      support,
      gitHosts,
      new GateFixRunner(support, runner, ctxHelper, gitHosts),
      this.progressStore,
      timing
    );
  }

  /**
   * Live prompt preview (verbatim from the route's former pipeline case): the
   * fix body knob or default with the run's canonical vars. The
   * pipeline-id/logs vars are run data (the failed pipeline is known only at
   * run time) — empty here, filled at Phase-2 preview work (I5).
   */
  async previewPrompt(
    ctx: FlowCtx,
    node: NodeRow | null,
    params: PromptPreviewParams
  ): Promise<NodePromptPreview | null> {
    const branch = ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx);
    const mode = this.ctxHelper.execMode(ctx);
    // one merged config read serves both the body knob and the exclusion knob
    // (run-data-selection.md §3.5: preview == run per identical vars)
    const config = await nodeRoles.previewConfig(this, node);
    const configBody = configString(config, 'fix_prompt_body') ?? null;
    const asm = prompts.assemblePrompt(
      FIX_PROMPT_KEY,
      {
        ...this.ctxHelper.taskPromptVars(ctx),
        'run.branch': branch,
        'ci.pipelineId': '',
        'run.checkoutNote': mode === 'local' ? fixCheckoutInstruction(branch) : '',
        'dev.message': params.instructions ? `Developer guidance: ${params.instructions}` : '',
        'ci.logs': '',
      },
      { body: configBody, config }
    );
    return { templateKey: FIX_PROMPT_KEY, configBody, assembly: asm };
  }

  /** A new gate episode must not present the previous run's output as current. */
  protected override async markRunning(ctx: FlowCtx, input: Record<string, unknown>): Promise<void> {
    const node = await this.node(ctx);
    await this.support.setNode(node.id, {
      input: JSON.stringify(input),
      output: null,
    });
  }

  async run(ctx: FlowCtx, input: PipelineInput, config: Record<string, unknown>): Promise<RunOutcome> {
    // the fix-run prompt-body knob folds into the per-run prompt override path
    if (!input.prompt) {
      const body = configString(config, 'fix_prompt_body');
      if (body) input = { ...input, prompt: body, promptIsBody: true } as PipelineInput;
    }

    const node = await this.node(ctx);
    await this.markRunning(ctx, input as unknown as Record<string, unknown>);

    const label = input.branchName ? `pipeline (${input.branchName})` : 'pipeline';
    return this.waitLoop.run({
      ctx,
      node,
      input,
      config,
      label,
      progress: GateWaitLoop.fresh(),
      // T05: fence every gate terminal on the attempt captured at run start
      // (the node row read above) — a superseded gate's late finish can
      // never publish over its successor.
      finish: outcome =>
        this.applyOutcome(ctx, outcome, { fenceSuperseded: node.attemptId != null, attemptId: node.attemptId }),
    });
  }

  /**
   * The first turn on a never-run gate runs the gate with the message as the
   * fix-run prompt body (Composer-as-Prompt); turns after a run are the
   * guidance refine.
   * C5: the first turn probes the resolver BEFORE running — an unresolvable
   * MR target answers with the levers hint instead of the resolver's throw
   * (the `sendChat` claim reverts through `chatRevert`, no run; the unnamed
   * fallback is DB-only, so the probe never contacts the host). Later turns
   * probe nothing — the run resolves through
   * the previous input's branchName or the fallback, and an unresolvable
   * target surfaces the resolver's typed error like resolve's does.
   */
  override async chat(ctx: FlowCtx, content: string, model?: string): Promise<string> {
    const node = await this.node(ctx);
    const config = this.parseRunConfig(await this.nodeConfig(ctx));
    if (this.isFirstTurn(node, ctx.turnClaim?.previousStatus)) {
      try {
        await mrTargetResolver.resolve(ctx, null);
      } catch {
        await this.revertClaimedTurn(ctx);
        return PIPELINE_CHAT_HINT;
      }
      const outcome = await this.run(
        ctx,
        this.inputSchema.parse({
          prompt: content,
          promptIsBody: true,
          model: model ?? null,
        }),
        config
      );
      return outcome.reply;
    }
    const prevInput = (node.input ?? {}) as PipelineInput;
    const outcome = await this.run(
      ctx,
      this.inputSchema.parse({
        ...prevInput,
        message: content,
        prompt: null,
        promptIsBody: false,
        model: model ?? null,
      }),
      config
    );
    return outcome.reply;
  }

  /**
   * Restart recovery re-enters the wait from the durable progress (step 05,
   * Invariant 9): the loop resumes with its persisted budget (`fixes`,
   * `manualPlays`, `lastSeen`) and ORIGINAL deadline, and publishes the
   * terminal through the one outcome path. No persisted progress (or an
   * unparseable one) is `manual` with the reason — never a fabricated fresh
   * wait that would re-spend the fix budget.
   *
   * Cadence note (T16): recovery is BOUNDED to {@link GATE_RECOVERY_MAX_POLLS}
   * poll(s) — one immediate check. A gate that reaches a terminal within the
   * bound publishes it here (`recovered`); a gate still waiting returns
   * `manual`, which the recovery seam maps to a fenced fail for user retry
   * (`runtime/reconcile/recoveryDriver.ts` completeNodeFromResult) — the
   * retry re-claims the node as a fresh episode through the normal run path.
   * The alternatives were rejected on that same contract: returning
   * `recovered` without a terminal violates the recover ABI
   * (`shared/types/recovery.ts` — recovered means a terminal was produced)
   * and the still-`running` node would be orphan-failed when its lease lapses
   * (recoveryDriver recoverLocal, no run row), while an unbounded inline wait
   * blocked every other node in the reconciler pass for the whole gate
   * timeout. A fresh episode never inherits this snapshot's deadline/budget:
   * the loop's episode-identity check (T16) resets mismatched progress.
   */
  async recover(ctx: FlowCtx, node: NodeRow, _result: AgentRunResult, note: string): Promise<RecoveryResult> {
    void _result;
    let progress: GateProgress;
    try {
      const loaded = await this.progressStore.load(ctx, node.id);
      if (!loaded) {
        return {
          kind: 'manual',
          reason:
            'no durable gate progress to resume. Retry the node (an already-green head pipeline finishes immediately)',
        };
      }
      progress = loaded;
    } catch (e: unknown) {
      return {
        kind: 'manual',
        reason: `the persisted gate progress is unparseable: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
    const input = this.inputSchema.parse(node.input ?? {});
    let config: Record<string, unknown>;
    try {
      config = this.parseRunConfig(await this.nodeConfig(ctx));
    } catch (error) {
      return {
        kind: 'manual',
        reason: `pipeline config is invalid. ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const label = input.branchName ? `pipeline (${input.branchName})` : 'pipeline';
    try {
      await this.waitLoop.run({
        ctx,
        node,
        input,
        config,
        label,
        progress,
        maxPolls: GATE_RECOVERY_MAX_POLLS,
        finish: o =>
          this.applyOutcome(ctx, o, {
            note: `recovered: ${note}`,
            fenceSuperseded: node.attemptId != null,
            attemptId: node.attemptId,
          }),
      });
    } catch (e: unknown) {
      if (e instanceof GateRecoveryBoundReachedError) {
        return {
          kind: 'manual',
          reason:
            'the gate is still waiting after a bounded recovery check. Retry the node to resume watching the pipeline',
        };
      }
      throw e;
    }
    return { kind: 'recovered' };
  }
}
