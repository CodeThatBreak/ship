import 'server-only';

import { z } from 'zod';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import { prompts } from '../../../prompts/promptLibrary';
import { agentRunner, type AgentRunner } from '../../../harness/harnessExports';
import { appendRunBlock } from '../../shared/promptBlocks';
import { AgentRunNode } from '../../shared/agentRunNode';
import { flowCtxHelper } from '../../shared/runContext';
import { nodeRoles } from '../../shared/nodeRoles';
import { type FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type NodePromptPreview } from '../../shared/nodeRoles/types/nodeRoles';
import { type NodeTriggerRun } from '../../shared/types/nodeTriggerRun';
import { type RunOutcome } from '../../shared/types/runOutcome';
import type { NodeCapabilities } from '../../shared/capabilities';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import { EVENT_KIND, RUN_STATUS } from '../../../constants/vocabulary';
import { NODE_STATUS } from '../../../constants/nodeStatus';
import type { ConfigField } from '../../../templates/nodeConfig';
import { DEFAULT_MCP_SOURCES, mcpSourcesSchema } from '../../../templates/schemas/mcpSources';
import { configString, mcpSourcesOf, mcpSourceConfigFields } from '../../../templates/nodeConfig';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import { BuildRunSupport } from './buildRunSupport';
import { branchStore } from './branchStore';
import { BuildTriggerPlanner } from './buildTriggerPlanner';
import { BuildPromptAssembler } from './buildPromptAssembler';
import { BuildFinalizer } from './buildFinalizer';
import { AGENT_TOOL_SETS } from '../../../agentTools/constants/agentTools';
import { BuildConsumes, BuildInput, BuildOutput } from './schema';
import { BUILD_CHAT_HINT } from './constants/chatHint';
import { replayReplyEnvelope } from '../../shared/utils/replayReplyEnvelope';

/**
 * The build def (the SDLC chain's code stage): one approved plan materializes
 * as one build run.
 *
 * Composition (engine overhaul §12): the def is a thin orchestrator over its
 * collaborators — `BuildTriggerPlanner`, `BuildPromptAssembler` and
 * `BuildFinalizer`. The def keeps declarative metadata and run/refine/chat/
 * recover orchestration.
 */
export class BuildNode extends AgentRunNode<BuildInput, BuildOutput> {
  readonly key = NODE_KEYS.BUILD;
  readonly label = 'Build';
  /** §T4: chat messages refine the build — the node rerun-with-feedback recipe.
   *  The first turn before a run IS the build prompt (composer-as-prompt, plan's
   *  precedent): it carries the prompt body against the approved plan. */
  override readonly capabilities: NodeCapabilities = {
    panelTitle: 'Code changes',
    refinable: true,
    promptNode: NODE_KEYS.BUILD,
    startLabel: 'Start build',
  };
  /** Engine-dispatch metadata (§T3): the build kind occupies the chain's build role. */
  override readonly chainRole = NODE_KEYS.BUILD;
  readonly promptKeys: readonly string[] = [NODE_KEYS.BUILD, 'build_refine'];
  override readonly promptSections: readonly string[] = [NODE_KEYS.BUILD];
  readonly order = 20;
  override readonly edges = [[NODE_KEYS.PIPELINE, 'next']] as const;

  /** Composed run machinery built from this def's injected services so a test stub rides the same seam. */
  protected readonly buildRun: BuildRunSupport;
  private readonly triggerPlanner: BuildTriggerPlanner;
  private readonly promptAssembler: BuildPromptAssembler;
  private readonly finisher: BuildFinalizer;

  constructor(
    support: NodeSupport = nodeSupport,
    runner: AgentRunner = agentRunner,
    ctxHelper: FlowContextHelper = flowCtxHelper
  ) {
    super(support, runner, ctxHelper);
    this.buildRun = new BuildRunSupport(support, ctxHelper);
    this.triggerPlanner = new BuildTriggerPlanner(support);
    this.promptAssembler = new BuildPromptAssembler(this.buildRun, ctxHelper);
    this.finisher = new BuildFinalizer(support, this.buildRun, BuildOutput, this.key);
  }

  readonly inputSchema = BuildInput;
  readonly outputSchema = BuildOutput;
  override readonly consumes = BuildConsumes;
  /** validation-only: the build-progress fence has no feedback turn — a
   *  missing/unparseable report with pending steps fails the node (step 05) */
  override readonly retryBudget = 0;

  /** Step 08 (Invariant 10): the build agent gets the full toolset. */
  override agentTools() {
    return [...AGENT_TOOL_SETS.build];
  }

  /** Typed config knobs (defaults = today's behavior). */
  override readonly configSchema = z.object({
    prompt_body: z.string().optional(),
    /** custom branch naming, e.g. "bugfix/{ticket}-{id}"; empty = built-in pattern */
    branch_pattern: z.string().default(''),
    /** comma-separated labels applied to the MR this build creates (engine-consumed) */
    mr_labels: z.string().default(''),
    /** commit-fix agent attempts when the push is rejected during MR creation (engine-consumed) */
    max_commit_fix_attempts: z.number().int().min(1).default(2),
    /** ambient MCP servers for build/refine agent runs — defaults to ALL sources enabled */
    mcp_sources: mcpSourcesSchema.default(DEFAULT_MCP_SOURCES),
  });
  override readonly configFields = [
    { key: 'prompt_body', label: 'Prompt body', type: 'text', help: 'User-editable prompt body for build runs.' },
    {
      key: 'branch_pattern',
      label: 'Branch pattern',
      type: 'string',
      help: 'Tokens: {prefix} {slug} {ticket} {id}. Empty = built-in bugfix/feature pattern.',
    },
    {
      key: 'mr_labels',
      label: 'MR labels',
      type: 'string',
      help: 'Comma-separated labels applied to the merge request this build creates (instance defaults are merged in too).',
    },
    {
      key: 'max_commit_fix_attempts',
      label: 'Max commit-fix attempts',
      type: 'number',
      help: 'Commit-fix agent runs when the push is rejected while creating the MR.',
    },
    ...mcpSourceConfigFields,
  ] as const satisfies readonly ConfigField[];

  /**
   * Engine-triggered runs (the plan → build edge activation when the plan is
   * approved): the approved plan + the plan run's model. {@link BuildTriggerPlanner}
   * owns the materialization.
   */
  override async triggerRuns(ctx: FlowCtx): Promise<NodeTriggerRun[]> {
    return this.triggerPlanner.triggerRuns(ctx);
  }

  async run(ctx: FlowCtx, input: BuildInput, config: Record<string, unknown>): Promise<RunOutcome> {
    // Chat refine on an existing build agent is a different path
    if (input.feedback) return this.refine(ctx, input);

    const node = await this.node(ctx);
    const plan = input.plan;
    if (!plan) throw new Error('plan is required for a build');

    // the prompt-body knob folds into the per-run prompt override path as a
    // BODY to render (promptIsBody: true — the review/pipeline/resolve
    // precedent), never a verbatim override: a verbatim fold sent the raw
    // {{plan.approved}}/{{plan.checklist}} tokens to the agent unfilled.
    // Rebuilt through the schema (G16: no mutation, no cast).
    if (!input.prompt) {
      const body = configString(config, 'prompt_body');
      if (body) input = BuildInput.parse({ ...input, prompt: body, promptIsBody: true });
    }

    const mode = this.ctxHelper.execMode(ctx);
    // C1–C3 (build-standalone-flows.md): `input.branchName` now selects the
    // branch a WHOLE build runs on — the named branch fact's git ref,
    // resolved through the same guard the commit-fix path uses (a missing or
    // ref-less fact fails typed). It replaces the computed branch everywhere
    // the computed one currently flows: the worktree bind (the delivered
    // origin-only worktree fallback resolves an origin-only name), the local
    // startingRef, the branch-dependent prompt assembly, and the finalizer's
    // branch argument. The SDLC chain's inputs always carry null → computed.
    const branch = input.branchName
      ? await this.namedBranchRef(ctx, input.branchName, 'build on it')
      : this.buildRun.branchName(ctx, config);
    const label = 'build';

    const { worktree, setupNote } = await this.buildRun.worktree(ctx, branch, node.id);

    const prompt = (
      await this.promptAssembler.assemble(ctx, config, {
        plan,
        promptOverride: input.prompt,
        promptIsBody: input.promptIsBody ?? false,
        setupNote,
        branch: input.branchName ? branch : undefined,
      })
    ).assembly.final;

    // C1: a named-branch build starts from the fact's git ref in BOTH modes —
    // locally the worktree is already bound to it; in cloud the agent branches
    // off it instead of the default ref (a computed build keeps the
    // default-ref start — the SDLC byte-parity).
    const startingRef = mode === 'local' || input.branchName ? branch : (ctx.repo?.defaultBranch ?? 'main');

    return this.execute(ctx, {
      input: { ...input, prompt },
      prompt,
      agent: {
        mode: 'agent',
        name: `build ${ctx.task.key}`,
        autoCreatePR: false,
        // worktree mode: the branch already exists (created with the worktree);
        // cloud mode: a computed build branches off the default ref, a
        // named-branch build off the fact's git ref (C1)
        startingRef,
        cwd: worktree ?? undefined,
        model: input.model,
        settingSources: mcpSourcesOf(config),
      },
      label,
      // C1: on a named-branch build the finalizer records the named branch
      // outright (the refine precedent `input.branchName ? gitBranch :
      // detected`) — the detection path is for computed branches the agent
      // may have renamed.
      finalize: result =>
        this.finisher.finalize(ctx, result, branch, node.id, { namedBranch: Boolean(input.branchName) }),
    });
  }

  /**
   * The ONE branch-fact guard the whole-build (`run`) and commit-fix
   * (`refine`) paths resolve a named `input.branchName` through, so the two
   * cannot drift (build-standalone-flows.md C2/C3/E2). `branchStore.gitBranch`
   * collapses "no row" and "row without gitBranch" into one null; the honest
   * behavior distinguishes them — both cases fail typed with the message
   * naming the fact, and the purpose tail keeps the refine path's commit-fix
   * copy byte-identical.
   */
  private async namedBranchRef(ctx: FlowCtx, branchName: string, purpose: string): Promise<string> {
    const fact = await branchStore.find(ctx.flow.id, branchName);
    if (!fact) {
      throw new Error(`branch fact "${branchName}" does not exist. Cannot ${purpose}`);
    }
    if (!fact.gitBranch) {
      throw new Error(`branch fact "${branchName}" has no git branch. Cannot ${purpose}`);
    }
    return fact.gitBranch;
  }

  /** Chat-driven changes: follow up on the build agent, regenerate the diff. */
  private async refine(ctx: FlowCtx, input: BuildInput): Promise<RunOutcome> {
    const feedback = input.feedback;
    if (!feedback) throw new Error('feedback is required for a build refine');
    const node = await this.node(ctx);
    if (!node.agentId) {
      // no build agent yet — a full build with the latest plan + note. Step 05:
      // WITHOUT a plan this used to build from an empty string (the
      // `(plan?.content ?? "")` silent default) — refuse loudly instead.
      // A9 (build-standalone-flows.md): the read is the SAME nodeType-filtered
      // one `approvedPlan` uses — one "latest plan" definition per kind; the
      // old unfiltered read could reach across node kinds.
      const plan = await this.support.latestArtifact(ctx.flow.id, 'plan', { nodeType: NODE_KEYS.PLAN });
      if (!plan?.content) {
        throw new Error(
          'build refine has no build agent to follow up on and no approved plan to build from. Start a build first'
        );
      }
      // T14: the fallback rebuild carries the caller's branch/prompt
      // fields through — dropping `branchName` re-bound a commit-fix run
      // (reachable with no build agent yet) to a freshly computed branch
      // instead of the MR branch it was asked to fix
      return this.run(
        ctx,
        this.inputSchema.parse({
          plan: plan.content + `\n\nDeveloper note: ${feedback}`,
          branchName: input.branchName ?? null,
          prompt: input.prompt ?? null,
          promptIsBody: input.promptIsBody,
          model: input.model ?? null,
        }),
        await this.nodeConfig(ctx)
      );
    }

    let prompt = prompts.resolve(
      'build_refine',
      { ...this.ctxHelper.taskPromptVars(ctx), 'dev.message': feedback },
      input.prompt
    );
    const config = await this.nodeConfig(ctx);
    let gitBranch = this.buildRun.flowBranch(ctx);
    if (input.branchName) {
      // the same shared guard run() resolves through (C2/C3) — the commit-fix
      // copy is preserved byte-identically through the purpose tail
      gitBranch = await this.namedBranchRef(ctx, input.branchName, 'run a commit fix on it');
    }
    const { worktree, setupNote } = await this.buildRun.worktree(ctx, gitBranch, node.id);
    // §3.4: the advisory rides the same append+normalization seam every
    // run-time block does — a note with blank runs can't corrupt the prompt
    prompt = appendRunBlock(prompt, this.buildRun.setupAdvisory(setupNote));
    const outcome = await this.execute(ctx, {
      input: { feedback, prompt: input.prompt ?? null, model: input.model ?? null, branchName: input.branchName },
      prompt,
      agent: {
        mode: 'agent',
        name: `build refine ${ctx.task.key}`,
        followUpOn: node.agentId,
        startingRef: gitBranch,
        cwd: worktree ?? undefined,
        model: input.model,
        settingSources: mcpSourcesOf(config),
      },
      label: 'build refine',
      finalize: async result => {
        // T14: never clobber a good branch with ''. Resolution order:
        // what this run pushed → the previous output's branch (a refine
        // never loses the branch it ran on) → the branch the refine
        // bound at start. Only when nothing resolves does the refine
        // fail typed — and the agent's reply is never recorded as a
        // placeholder "diff" artifact either way.
        const detected = input.branchName ? gitBranch : await this.buildRun.refineBranch(ctx, result);
        const previousBranch =
          node.output != null && typeof node.output.branch === 'string' && node.output.branch.length > 0
            ? node.output.branch
            : null;
        const branch =
          (detected != null && detected.length > 0 ? detected : null) ??
          previousBranch ??
          (gitBranch.length > 0 ? gitBranch : null);
        if (!branch) {
          const message =
            'the build refine resolved no branch (the run reported none and the node carries no previous branch). The previous build output was left untouched';
          await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.OUTPUT_CONTRACT_VIOLATION, message, {
            nodeKey: this.key,
          });
          return {
            status: 'failed' as const,
            output: {},
            event: 'build refine failed. No branch resolved',
            eventData: { error: message },
            reply: message,
          };
        }
        const art = await this.buildRun.diffArtifact(ctx, node.id, branch, {
          noDiffContent: '(diff unavailable. Fetch from GitLab)',
          extraMeta: { feedback },
        });
        return {
          status: 'done' as const,
          output: this.outputSchema.parse({ branch, latestArtifact: art.id }),
          event: `build updated per feedback; new diff ready`,
          reply: result.result ?? 'Done.',
        };
      },
    });
    return outcome;
  }

  /**
   * The first turn on a never-run node IS the build prompt: the composer's
   * message is the build's prompt body, with the materialized plan as the
   * run's input (the composer-as-prompt shape plan introduced — the composer
   * is prefilled with build's prompt body, which already renders the plan).
   * B2 (build-standalone-flows.md): when nothing is materializable (no plan
   * artifact AND no `input_map.plan`), the turn answers the
   * {@link BUILD_CHAT_HINT} — the `sendChat` claim reverts through
   * `chatRevert`, no run, no 500 (the C5 pattern).
   * Turns after a run are the `feedback` refine.
   */
  override async chat(ctx: FlowCtx, content: string, model?: string): Promise<string> {
    if (this.isFirstTurn(await this.node(ctx), ctx.turnClaim?.previousStatus)) {
      // probe plan materializability (artifact OR mapped — the same read the
      // trigger's fallback uses) BEFORE running anything
      const plan = await this.triggerPlanner.materializablePlan(ctx);
      if (!plan) {
        await this.revertClaimedTurn(ctx);
        return BUILD_CHAT_HINT;
      }
      const outcome = await this.run(
        ctx,
        this.inputSchema.parse({
          plan,
          prompt: content,
          promptIsBody: true,
          model: model ?? null,
        }),
        await this.nodeConfig(ctx)
      );
      return outcome.reply;
    }
    return super.chat(ctx, content, model);
  }

  /**
   * Live prompt preview: same branch/instructions/checklist path as `run`
   * (the ONE {@link BuildPromptAssembler} assembly — CR-004). Worktree setup
   * notes appear only after a worktree exists (null beforehand).
   */
  async previewPrompt(ctx: FlowCtx, node: NodeRow | null): Promise<NodePromptPreview | null> {
    const config = await nodeRoles.previewConfig(this, node);
    const planRow = await this.support.latestArtifact(ctx.flow.id, 'plan', { nodeType: NODE_KEYS.PLAN });
    const configBody = configString(config, 'prompt_body') ?? null;
    const { configBody: resolvedBody, assembly } = await this.promptAssembler.assemble(ctx, config, {
      plan: planRow?.content ?? null,
      promptOverride: configBody,
      // the knob is a BODY to render (the run() fold sets promptIsBody too) —
      // CR-004: the preview cannot drift from the prompt a run actually sends
      promptIsBody: configBody != null,
      setupNote: null,
    });
    return {
      templateKey: NODE_KEYS.BUILD,
      configBody: resolvedBody,
      assembly,
    };
  }

  /**
   * Complete a build whose agent run was orphaned (server restarted mid-run)
   * but left commits on the build branch. Non-finished recorded runs are
   * `manual` (the fixed recovery ABI — never a bare false).
   */
  async recover(ctx: FlowCtx, node: NodeRow, result: AgentRunResult, note: string): Promise<RecoveryResult> {
    if (result.status !== RUN_STATUS.FINISHED) {
      return {
        kind: 'manual',
        reason: `the build run ended with ${result.status}. The branch state is re-derived on retry`,
      };
    }
    // R5: the restart window between agent-finish and the hold transition — a recorded reply replays the hold, never manual.
    const replayed = await replayReplyEnvelope({
      applyOutcome: (c, o, opts) => this.applyOutcome(c, o, opts),
      ctx,
      node,
      result,
      note,
      label: this.label,
    });
    if (replayed) return replayed;
    // C8 (build-standalone-flows.md): recovery prefers the recorded input's
    // `branchName` — the named branch fact's git ref, re-resolved through the
    // store — over the agent-reported branch. A missing or ref-less fact
    // during recovery must NOT crash the recovery loop: it falls back to the
    // existing selection below (the retry path's shared branch-fact guard
    // surfaces the fact miss typed).
    const recorded = await this.recordedNamedBranchRef(ctx, node);
    const branch = recorded ?? this.buildRun.reportedBranch(result) ?? this.buildRun.flowBranch(ctx);
    await this.recoverBranch(ctx, node, branch, note);
    return { kind: 'recovered' };
  }

  /**
   * The recorded input blob's `branchName` fact ref (C8) — null when the node
   * carries no blob, the field is absent/non-string, or the fact does not
   * resolve. The blob is a parsed jsonb object shape-checked here; recovery
   * treats every miss as "no recorded branch", never as a failure.
   */
  private async recordedNamedBranchRef(ctx: FlowCtx, node: NodeRow): Promise<string | null> {
    const input = node.input;
    if (input == null || typeof input !== 'object' || Array.isArray(input)) return null;
    const branchName: unknown = input.branchName;
    if (typeof branchName !== 'string' || branchName.length === 0) return null;
    const fact = await branchStore.find(ctx.flow.id, branchName);
    return fact?.gitBranch ?? null;
  }

  /** Recover an orphaned build from a known branch (reconcile calls this too). */
  async recoverBranch(ctx: FlowCtx, node: NodeRow, branch: string, note: string): Promise<void> {
    if (node.status !== NODE_STATUS.RUNNING) return;
    // T05: a superseded recovery must not even start its side effects (flow
    // branch pointer, diff artifact) — the snapshot's attempt must still be
    // the node's current token before anything lands.
    if (node.attemptId != null) {
      const current = await this.node(ctx);
      if (current.attemptId !== node.attemptId || current.status !== NODE_STATUS.RUNNING) return;
    }
    await this.support.setFlowBranch(ctx.flow.id, branch);
    ctx.flow.mrBranch = branch;
    const art = await this.buildRun.diffArtifact(ctx, node.id, branch, {
      noDiffContent: '(diff unavailable. Fetch from GitLab)',
      extraMeta: { recovered: true },
    });
    await this.applyOutcome(
      ctx,
      {
        status: 'done',
        output: this.outputSchema.parse({ branch, latestArtifact: art.id }),
        event: `build recovered on branch ${branch}; diff ready for review`,
        eventData: { stat: art.stat, recovered: true },
        reply: '',
      },
      { note, fenceSuperseded: node.attemptId != null, attemptId: node.attemptId }
    );
  }
}
