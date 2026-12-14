import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type RunOutcome } from '../../shared/types/runOutcome';
import { DeclarativeNode } from '../../shared/declarativeNode';
import { VerifyDefSchema, type VerifyDef } from '../../schemas/declarativeSchemas';
import { EVENT_KIND } from '../../../constants/vocabulary';
import { NODE_STATUS } from '../../../constants/nodeStatus';
import { EVENT_CODE } from '@/constants/eventCodes';
import { EFFECTS_CONFIG_FIELD } from '../../../constants/effectsConfig';
import { NODE_RUN_STATUS, type NodeRunStatus } from '../../../../../constants/flow';
import { OutputContractError } from '../../../errors/outputContractError';
import { RunSupersededError } from '../../../errors/runSupersededError';
import { worktreeManager as pinnedWorktreeManager } from '../../../runtime/worktreeLifecycle';
import type { WorktreeManager } from '../../../runtime/worktreeLifecycle/worktreeManager';
import type { WorktreeBinding } from '../../../runtime/worktreeLifecycle/types/worktreeBinding';
import { sandboxManager as pinnedSandboxManager } from '../../../runtime/sandboxes/sandboxRuntime';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { SandboxBinding } from '../../../runtime/sandboxes/types/sandboxTypes';
import { withHeartbeat } from '../../../runtime/sandboxes/utils/withHeartbeat';
import { AGENT_TOOL, AGENT_TOOL_DESCRIPTORS } from '../../../agentTools/constants/agentTools';
import type { ToolDescriptor } from '../../../agentTools/types/tools';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { VerifyRunInput, VerifyProgressSchema, VerifyOutputSchema, type VerifyProgress } from './schema';
import { VERIFY_REPORT_ARTIFACT, VERIFY_AGENT_PROMPT_KEY } from './constants/verifyVocabulary';
import { VerifyFixRunner } from './verifyFixRunner';
import { VerifyProgressStore } from './verifyProgressStore';
import { buildVerifySandboxSpec } from './verifySandboxSpec';
import { VerifyPreviewRunner } from './verifyPreviewRunner';
import { VerifyAgentRunner } from './verifyAgentRunner';
import { VerifyCommandRunner } from './verifyCommandRunner';
import type { VerifyAttempt } from './types/verifyAttempt';
import { VERIFY_MODE } from '../../../constants/declarative';
import { AgentOutputError } from '../../shared/agent/outputError/outputErrorExports';
import { AgentReplySignal } from '../../shared/agent/replyEnvelope/replyEnvelopeExports';

/**
 * The declarative verify node (verify-sandbox-node plan Task 2.4): one runtime
 * class per `node_templates` row with kind='verify'. Command mode — the
 * author's `verify_command` runs inside an isolated Docker sandbox provisioned
 * from the flow's worktree, with the mapped input in `$DEVFLOW_INPUT` and the
 * report JSON written to `$DEVFLOW_OUTPUT`.
 *
 * Agent mode (`verify_mode: 'agent'`, the verify-agent-mode plan): the verdict
 * comes from a verification agent run (`VerifyAgentRunner` — the verdict
 * source) whose locked output contract is the engine-fixed verdict envelope
 * `{ passed, summary, findings, report }`. The declared `output_schema`
 * governs the `report` field in BOTH modes (the rule is mode-invariant) and
 * the fix loop re-verifies with another agent run after each fix.
 *
 * Contract:
 *  - local mode only: a cloud flow fails loudly, never falling back to the
 *    developer's checkout (the container's own security contract lives in the
 *    `SandboxHost` — 127.0.0.1-only ports, one bind-mount, resource limits)
 *  - the run is synchronous under the node claim: `withHeartbeat` keeps the
 *    lease alive across provisioning and the verify command (Invariant 2)
 *  - the deadline is durable: the `VERIFY_PROGRESS_ARTIFACT` meta carries the
 *    armed window — a resume keeps the original deadline (the GateWaitLoop
 *    precedent) and an already-elapsed one fails without provisioning; but a
 *    timeout TERMINAL resets the progress (T15, like passed/watch), so the
 *    next retry arms a fresh window instead of failing instantly forever
 *  - the sandbox is node-scoped and ALWAYS destroyed at run terminal, success
 *    or failure, through `destroyNodeSandbox` (the row is the durable truth;
 *    the startup sweeper is the crash backstop)
 *  - the declared `output_schema` governs the `report` exactly like the
 *    script node's output contract: a produced report without a declared
 *    schema is a typed output-contract violation — nothing is published
 *    unvalidated
 *  - the bounded fix loop (Phase 4): a failed verification with a budget
 *    spends one fix agent run per cycle (reproduce in the failed sandbox →
 *    restart → re-verify), persisting the spent budget + the loop's phase
 *    (`fixing` → `health` → `verifying`) so a restart mid-loop never re-spends
 *    the budget and the panel's step tracker reads the phase from durable
 *    progress instead of inferring it from event ordering; a resume mid-loop
 *    re-enters at `verifying` after the sandbox comes back (a fix run dies
 *    with the process — the spent budget stays); `max_fix_attempts: 0` is
 *    watch mode — the honest verdict rides a done outcome and the chain
 *    advances (the gate's zero-budget stance)
 *
 * Must never: run the verify command outside the sandbox; re-arm the deadline
 * mid-resume (only a timeout/passed/watch TERMINAL resets it — the next run
 * arms fresh); leave a RUN's sandbox alive after the node terminal (the one
 * deliberate exception is the deploy-to-inspect PREVIEW — `previewSandbox`
 * brings a sandbox up beside a non-running node without claiming it: no
 * verdict changes, the startup sweeper reconciles it, a real run adopts and
 * destroys it at its own terminal); publish over a superseded run (a
 * RunSupersededError ends the loop quietly — the superseding claim owns the
 * terminal).
 */
export class VerifyNode extends DeclarativeNode<VerifyDef> {
  readonly promptKeys = [VERIFY_AGENT_PROMPT_KEY] as const; // agent-mode verification body (fix keys resolve internally)
  override readonly promptSections = [VERIFY_AGENT_PROMPT_KEY] as const;
  readonly order = 1004; // after the script kind's 1003
  override readonly retryable = true;

  /** no declared input contract — the input is the previous node's output */
  override readonly inheritsParentInput = true;

  readonly inputSchema = VerifyRunInput;
  /** the persisted `output` envelope — the `report` field's own contract is
   *  validated at run time against the declared `output_schema` */
  readonly outputSchema = VerifyOutputSchema;

  override readonly configFields = [
    {
      key: 'verify_mode',
      label: 'Verify mode',
      type: 'select' as const,
      options: [
        {
          value: 'command',
          label: 'Command',
          description:
            'Your verify_command runs inside the sandbox; its exit code + $DEVFLOW_OUTPUT decide',
        },
        {
          value: 'agent',
          label: 'Agent',
          description:
            'A verification agent exercises the live app with the sandbox tools and returns the verdict',
        },
      ],
    },
    {
      key: 'verify_model',
      label: 'Verify model',
      type: 'string' as const,
      nullable: true,
      help: "The verification agent's model (empty = the flow/default model)",
    },
    {
      key: 'verify_prompt_body',
      label: 'Verification brief',
      type: 'text' as const,
      help: "The verification agent's prompt body — what to verify and how strict. Empty = the default template body",
    },
    { key: 'image', label: 'Image', type: 'text' as const, help: 'Docker image the repo runs in, e.g. "node:22"' },
    {
      key: 'install_command',
      label: 'Install command',
      type: 'text' as const,
      help: 'Deps install run inside the container before the app (empty = skip)',
    },
    {
      key: 'run_command',
      label: 'Run command',
      type: 'text' as const,
      help: 'How the app starts inside the container, in /workspace (the flow worktree)',
    },
    { key: 'app_port', label: 'App port', type: 'number' as const },
    { key: 'health_path', label: 'Health path', type: 'text' as const, help: 'Path polled until the app answers 2xx/3xx' },
    { key: 'health_timeout_ms', label: 'Health timeout (ms)', type: 'number' as const },
    {
      key: 'verify_command',
      label: 'Verify command',
      type: 'text' as const,
      help: 'runs inside the sandbox with the mapped input in $DEVFLOW_INPUT; write the report JSON to $DEVFLOW_OUTPUT',
    },
    { key: 'timeout_ms', label: 'Timeout (ms)', type: 'number' as const, help: 'Agent mode usually needs more than the default — raise it.' },
    {
      key: 'env',
      label: 'Env allowlist (JSON array)',
      type: 'text' as const,
      help: `e.g. ["CI","NODE_ENV"]. Always available: PATH, HOME`,
    },
    {
      key: 'output_schema',
      label: 'Output schema',
      type: 'ts_output' as const,
      help: 'Required to publish the report. The $DEVFLOW_OUTPUT JSON must satisfy it (TS-lite members, same box as the agent node, or a pasted JSON Schema); without a schema a produced report is not published',
    },
    { key: 'max_fix_attempts', label: 'Max fix attempts', type: 'number' as const },
    EFFECTS_CONFIG_FIELD,
  ];

  declare readonly def: VerifyDef;

  private readonly sandboxManager: SandboxManager;
  private readonly worktrees: WorktreeManager;
  /** the fix loop's agent runs — HOW one fix happens (the loop owns WHEN) */
  private readonly fixRunner: VerifyFixRunner;
  /** agent mode's verification runs — HOW one verification happens (the loop owns WHEN) */
  private readonly agentVerifier: VerifyAgentRunner;
  /** command mode's exec + report plumbing — HOW one command attempt happens */
  private readonly commandRunner: VerifyCommandRunner;
  /** the durable run progress (deadline + fix budget) — HOW it persists */
  private readonly progressStore: VerifyProgressStore;
  /** deploy-to-inspect preview bring-up/teardown — HOW a preview happens */
  private readonly previewRunner: VerifyPreviewRunner;

  constructor(
    tmpl: { id: string; name: string; description: string | null; config: unknown },
    instanceKey?: string,
    services: {
      support?: NodeSupport;
      ctxHelper?: FlowContextHelper;
      sandboxManager?: SandboxManager;
      worktreeManager?: WorktreeManager;
      verifyFixRunner?: VerifyFixRunner;
      verifyAgentRunner?: VerifyAgentRunner;
      verifyCommandRunner?: VerifyCommandRunner;
    } = {}
  ) {
    super(tmpl, instanceKey, VerifyDefSchema.parse(tmpl.config ?? {}), 'verify', services.support, services.ctxHelper);
    this.sandboxManager = services.sandboxManager ?? pinnedSandboxManager;
    this.worktrees = services.worktreeManager ?? pinnedWorktreeManager;
    // the PipelineNode→GateFixRunner pattern: construct the default runner from
    // the node's own injected support/helper (their pin defaults fill gaps)
    this.fixRunner = services.verifyFixRunner ?? new VerifyFixRunner(services.support, undefined, services.ctxHelper);
    this.agentVerifier =
      services.verifyAgentRunner ?? new VerifyAgentRunner(services.support, undefined, services.ctxHelper);
    this.commandRunner =
      services.verifyCommandRunner ??
      new VerifyCommandRunner(services.support, this.sandboxManager, this.key, this.label);
    this.progressStore = new VerifyProgressStore(services.support);
    this.previewRunner = new VerifyPreviewRunner(services.support, services.ctxHelper, this.worktrees, this.sandboxManager);
  }

  /**
   * The kind's tool allowlist: `read_flow_state` + `report_failure` + the
   * sandbox trio (`sandbox_exec` / `sandbox_logs` / `sandbox_http`) — every
   * sandbox tool resolves only the authenticated attempt's own node, so an
   * agent can never reach another node's or another flow's sandbox.
   * Script-mode runs call no tools themselves; the trio serves the fix runs
   * (Phase 4) and the agent-mode verification runs (`verify_mode: 'agent'` —
   * the verifier drives the live app through it).
   */
  override agentTools(): ToolDescriptor[] {
    return [
      AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.READ_FLOW_STATE],
      AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.REPORT_FAILURE],
      AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.SANDBOX_EXEC],
      AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.SANDBOX_LOGS],
      AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.SANDBOX_HTTP],
    ];
  }

  async run(ctx: FlowCtx, rawInput: Record<string, unknown>, config: Record<string, unknown>): Promise<RunOutcome> {
    const cfg = this.runConfig(config);
    return this.runVerify(ctx, rawInput, cfg);
  }

  /** Deploy-to-inspect preview (the panel's Deploy) — delegates to the
   *  preview runner (HOW); this class owns WHEN (the door, never a claim). */
  override async previewSandbox(ctx: FlowCtx, config: Record<string, unknown>): Promise<boolean> {
    // the door runs detached with no node claim — every escape here (config
    // parse, node lookup) must still land as a node-scoped lifecycle row the
    // panel renders, never a bare throw into the null-keyed bg runner
    try {
      const node = await this.node(ctx);
      return await this.previewRunner.preview({ ctx, node, cfg: this.runConfig(config), label: this.label });
    } catch (e: unknown) {
      try {
        const node = await this.node(ctx);
        await this.support.emitLifecycle(
          ctx.flow.id,
          node.id,
          `${this.label}: preview deploy failed — ${e instanceof Error ? e.message : String(e)}`,
          undefined,
          undefined,
          { code: EVENT_CODE.VERIFY_PREVIEW_FAILED, attemptId: node.attemptId ?? undefined }
        );
      } catch {
        // node lookup itself failed (DB down) — nothing scoped left to emit to
      }
      return true;
    }
  }

  /** Tear down the preview sandbox (the panel's Stop preview). */
  override async stopPreviewSandbox(ctx: FlowCtx): Promise<boolean> {
    const node = await this.node(ctx);
    // T11 guard: a running/waiting node owns its sandbox (it may have
    // adopted the preview row) — Stop preview is a no-op there; the
    // previewOnly condition in the runner/manager is the durable backstop
    if (node.status === NODE_STATUS.RUNNING || node.status === NODE_STATUS.WAITING) return true;
    await this.previewRunner.stop(node.id);
    return true;
  }

  /** Restart recovery (the fixed recovery ABI): a verify run is never provably
   *  terminal from its run row — always `manual`. The retry re-runs the
   *  verification; `ensureNodeSandbox` adopts or re-creates the container
   *  idempotently, and the durable deadline keeps the original window. */
  async recover(_ctx: FlowCtx, _node: NodeRow, _result: AgentRunResult, _note: string): Promise<RecoveryResult> {
    void _note;
    return {
      kind: 'manual',
      reason: 'the verify run did not finish. Retry re-runs the verification (the sandbox is adopted or re-created)',
    };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async runVerify(ctx: FlowCtx, rawInput: Record<string, unknown>, cfg: VerifyDef): Promise<RunOutcome> {
    const node = await this.node(ctx);
    // every terminal from this run is attempt-fenced when the claim minted a
    // token — a superseded run can never publish over its successor (the
    // fence throws RunSupersededError, caught below / swallowed by BgRunner)
    const finish = (outcome: RunOutcome): Promise<RunOutcome> =>
      this.applyOutcome(ctx, outcome, {
        fenceSuperseded: node.attemptId != null,
        attemptId: node.attemptId ?? undefined,
      });
    // T11/T05 fence: every progress write of this run is conditional on the
    // node's CURRENT attempt token still being ours — a superseded run must
    // never clobber its successor's verify_progress. No token (unclaimed
    // legacy runs) = nothing to fence on, mirroring applyOutcome.
    const assertCurrentAttempt = async (): Promise<void> => {
      if (node.attemptId == null) return;
      const current = await this.node(ctx);
      if (current.attemptId !== node.attemptId) {
        throw new RunSupersededError(node.id, current.status, node.attemptId);
      }
    };
    const saveProgress = async (snapshot: VerifyProgress): Promise<void> => {
      await assertCurrentAttempt();
      await this.progressStore.save(ctx, node.id, snapshot);
    };
    // a progress reset must never fail a passed verification, and must never
    // clobber a successor run's progress — best-effort, guarded, loud on skip
    const resetProgress = async (): Promise<void> => {
      try {
        await assertCurrentAttempt();
        await this.progressStore.reset(ctx, node.id);
      } catch (e: unknown) {
        if (e instanceof RunSupersededError) throw e;
        try {
          await this.support.emitLifecycle(
            ctx.flow.id,
            node.id,
            `${this.label}: verify progress reset failed (${e instanceof Error ? e.message : String(e)}) — the next run may keep this run's deadline`
          );
        } catch {
          // best-effort signal only; the terminal outcome still publishes
        }
      }
    };
    if (cfg.verify_mode !== VERIFY_MODE.AGENT && !cfg.verify_command.trim()) {
      const msg = `${this.label}: no verify_command configured. Set one in the template editor`;
      return await finish({ status: NODE_RUN_STATUS.FAILED, output: {}, event: msg, reply: msg });
    }

    await this.markRunning(ctx, { ...rawInput, mapped: true });

    // the worktree the sandbox bind-mounts (cloud mode has none — loud, never a fallback)
    let binding: WorktreeBinding;
    let branch: string;
    try {
      const input = VerifyRunInput.parse(rawInput ?? {});
      branch = input.branchName ?? ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx);
      binding = await this.worktrees.ensureFlowWorktree(ctx, branch, { nodeId: node.id });
    } catch (e: unknown) {
      const msg = `${this.label}: ${e instanceof Error ? e.message : String(e)}`;
      // the detail rides `event` (persisted + banner-visible), not only the
      // discarded `reply` — every failure path here follows the same rule
      return await finish({
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: msg,
        reply: msg,
      });
    }
    if (binding.dir == null) {
      const msg = `${this.label}: verification sandboxes are local-mode only (cloud sandboxes are not supported yet)`;
      return await finish({
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: msg,
        reply: msg,
      });
    }
    const worktreeDir = binding.dir;

    // load-or-arm the durable deadline (the GateWaitLoop precedent): a fresh
    // run arms the window once; a resume keeps the original window — and an
    // already-elapsed one fails without provisioning anything
    // a corrupt progress blob must not trap every retry (the parse threw on
    // load forever, with no reachable reset) — discard it loudly and arm fresh
    let loaded: VerifyProgress | null;
    try {
      loaded = await this.progressStore.load(ctx, node.id);
    } catch (e: unknown) {
      await this.support.emitLifecycle(
        ctx.flow.id,
        node.id,
        `${this.label}: ignoring unreadable verify progress (${e instanceof Error ? e.message : String(e)}) — starting with a fresh deadline and fix budget`
      );
      loaded = null;
    }
    if (loaded != null && loaded.deadlineAt != null && Date.now() > loaded.deadlineAt) {
      // T15: an elapsed deadline at load means a resume arrived after its
      // window closed (crash downtime, or a retry long after a failed
      // terminal) — the original deadline is HONORED for this resume (no
      // provisioning, no silent re-arm mid-episode), but this timeout
      // TERMINAL resets the progress, so the NEXT retry arms a fresh window
      // and actually runs. The message says exactly that — retry works now.
      const msg = `${this.label}: verify timed out (the ${cfg.timeout_ms}ms deadline elapsed before this run). Retry the verify node to start a fresh ${cfg.timeout_ms}ms window`;
      await resetProgress();
      return await finish({
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: msg,
        reply: msg,
      });
    }
    const deadlineAt = loaded?.deadlineAt ?? Date.now() + cfg.timeout_ms; // null until armed — a fresh run arms it
    const progress: VerifyProgress =
      loaded == null || loaded.deadlineAt == null
        ? VerifyProgressSchema.parse({ phase: 'provisioning', deadlineAt, lastEvent: null })
        : loaded;
    if (loaded == null || loaded.deadlineAt == null) {
      await saveProgress(progress);
    }

    const spec = buildVerifySandboxSpec(cfg, worktreeDir);
    let destroyReason = 'verification finished';
    try {
      const sandbox = await withHeartbeat(
        this.support,
        node.id,
        this.sandboxManager.ensureNodeSandbox({
          ctx,
          nodeId: node.id,
          spec,
          healthPath: cfg.health_path,
          healthTimeoutMs: cfg.health_timeout_ms,
          attemptId: node.attemptId ?? null,
        })
      );
      progress.phase = 'verifying';
      await saveProgress(progress);

      // the bounded fix loop: run one verification attempt (command exec or
      // agent run); a failure with budget spends one fix run, restarts the
      // sandbox and re-verifies; budget 0 is watch mode — record the verdict
      // and advance (the gate's zero-budget stance)
      let fixes = progress.fixes ?? 0;
      const maxFixAttempts = cfg.max_fix_attempts;
      for (;;) {
        // the per-attempt deadline check (mode-shared on purpose): an
        // elapsed-mid-loop deadline ends the loop without spending anything —
        // no 1ms degenerate execs, no fix budget burned on attempts that
        // could never pass. An attempt that STARTS in-window is honored even
        // if it ends late (agent runs are not killed mid-flight).
        if (Date.now() > deadlineAt) {
          // T15: a timeout TERMINAL ends the episode — reset the durable
          // progress (like the passed/watch terminals) so the user's retry
          // arms a fresh window instead of reloading this elapsed deadline
          // and failing instantly without provisioning, forever.
          const msg = `${this.label}: verify timed out (the ${cfg.timeout_ms}ms deadline elapsed). Retry the verify node to start a fresh ${cfg.timeout_ms}ms window`;
          await resetProgress();
          return await finish({
            status: NODE_RUN_STATUS.FAILED,
            output: {},
            event: msg,
            reply: msg,
          });
        }
        const attempt = await this.runVerifyAttempt(ctx, node, cfg, rawInput, branch, sandbox, deadlineAt);
        if (attempt.passed) {
          // terminal-done resets the durable progress (fresh deadline + fix
          // budget next run) — a panel redeploy of a done node must not load
          // this run's elapsed window and fail as instantly timed out.
          // Non-timeout failed terminals keep the progress instead: a user
          // retry resumes the same window + spent budget, crash-resume
          // likewise. TIMEOUT failed terminals reset too (T15 — see the
          // deadline checks): an elapsed deadline is a closed episode.
          await resetProgress();
          return await finish({
            status: NODE_RUN_STATUS.DONE,
            output: { passed: true, sandboxId: sandbox.sandboxId, baseUrl: sandbox.baseUrl, report: attempt.report },
            artifact: {
              kind: VERIFY_REPORT_ARTIFACT,
              content: attempt.artifactContent,
              meta: attempt.artifactMeta,
            },
            event: `${this.label} verification passed`,
            reply: attempt.reply,
          });
        }
        if (maxFixAttempts === 0) {
          // watch mode: the honest verdict rides a done outcome and the chain
          // advances — no fix run ever starts
          const msg = `${this.label}: verification failed. Watch mode recorded the verdict and advanced the chain`;
          await resetProgress();
          return await finish({
            status: NODE_RUN_STATUS.DONE,
            output: { passed: false, sandboxId: sandbox.sandboxId, baseUrl: sandbox.baseUrl, report: attempt.report },
            artifact: {
              kind: VERIFY_REPORT_ARTIFACT,
              content: attempt.artifactContent,
              meta: attempt.artifactMeta,
            },
            event: msg,
            // the diagnostic rides the reply too — agent findings already
            // ride the artifact; command stderr now does (see runVerifyCommand)
            reply: `${msg}\n${attempt.diagnostic || '(no output)'}`,
          });
        }
        if (fixes >= maxFixAttempts) {
          destroyReason = 'verify command failed';
          // the diagnostic carries the tail (command: output heads; agent: summary + findings)
          const tail = attempt.diagnostic || '(no output)';
          const msg = `${this.label}: verification still failing after ${maxFixAttempts} fix run(s)`;
          const detail = `${msg}\n${tail}`;
          return await finish({
            status: NODE_RUN_STATUS.FAILED,
            output: { passed: false },
            // the final attempt's artifact + the tail in the event — the
            // verdict card and banner both show the last diagnostic
            artifact: {
              kind: VERIFY_REPORT_ARTIFACT,
              content: attempt.artifactContent,
              meta: attempt.artifactMeta,
            },
            event: detail,
            reply: detail,
          });
        }
        fixes++;
        progress.fixes = fixes;
        // the budget + fixing phase persist BEFORE the fix run — a crash mid-fix
        // never re-spends it, and the tracker reads the loop's phase from
        // durable state instead of inferring it from event ordering
        progress.phase = 'fixing';
        await saveProgress(progress);
        await this.fixRunner.fix({
          ctx,
          node,
          branch,
          report: attempt.fixContext,
          verifyCommand: cfg.verify_command,
          baseUrl: sandbox.baseUrl,
          attempt: fixes,
          maxFixAttempts,
          label: this.label,
          verifyMode: cfg.verify_mode,
        });
        await withHeartbeat(this.support, node.id, this.sandboxManager.restartNode(node.id));
        await this.support.emitLifecycle(ctx.flow.id, node.id, `sandbox restarted for fix run ${fixes}`, { attempt: fixes }, undefined, {
          code: EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX,
          attemptId: node.attemptId ?? undefined,
        });
        progress.phase = 'health';
        await saveProgress(progress);
        await withHeartbeat(
          this.support,
          node.id,
          this.sandboxManager.awaitNodeHealthy(node.id, cfg.health_path, cfg.health_timeout_ms)
        );
        await this.support.emitLifecycle(ctx.flow.id, node.id, `sandbox healthy again after fix run ${fixes}`, { attempt: fixes }, undefined, {
          code: EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX,
          attemptId: node.attemptId ?? undefined,
        });
        progress.phase = 'verifying';
        await saveProgress(progress);
      }
    } catch (e: unknown) {
      if (e instanceof RunSupersededError) {
        // a cancelled/retried verify mid-fix: the superseding claim owns the
        // terminal — end the loop quietly, echoing the node's current state
        // (the AgentRunNode superseded precedent; nothing is published)
        destroyReason = 'verification superseded';
        const current = await this.node(ctx);
        const output = current.output && typeof current.output === 'object' ? current.output : {};
        return {
          status: current.status as NodeRunStatus,
          output,
          event: `${this.label} superseded`,
          reply: '',
        };
      }
      if (e instanceof AgentOutputError) {
        // the verification agent's output contract failed (no_json /
        // agent_reported / schema_mismatch): the typed event first (the trail
        // explains the refusal), then the failed terminal through the one
        // persistence path — mirroring the OutputContractError branch
        destroyReason = 'verification agent failed to produce a verdict';
        const message = `${this.label}: ${e.detail.message}`;
        try {
          await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.OUTPUT_CONTRACT_VIOLATION, message, {
            nodeKey: this.key,
            code: e.code,
            issues: e.detail.issues,
          });
        } catch {
          // best-effort trail row — the terminal event below carries the same text
        }
        return await finish({
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: message,
          reply: e.detail.message,
        });
      }
      if (e instanceof AgentReplySignal) {
        // the verifier asked a question instead of judging — it has not
        // verified: loud, retryable, never a silent pass
        destroyReason = 'verification agent asked a question';
        const message = `${this.label}: the verification agent asked a question instead of returning a verdict: ${e.reply.message}`;
        try {
          await this.support.emitLifecycle(ctx.flow.id, node.id, message);
        } catch {
          // best-effort trail row — the terminal event below carries the same text
        }
        return await finish({
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: message,
          reply: message,
        });
      }
      if (e instanceof OutputContractError) {
        // the typed event first (the trail explains the refusal), then the
        // failed terminal through the one persistence path
        destroyReason = 'verify command produced an invalid report';
        const issues = [...e.issues];
        const message = `${this.label}: ${issues.length > 0 ? issues.join('; ') : 'output contract violation'}`;
        try {
          await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.OUTPUT_CONTRACT_VIOLATION, message, {
            nodeKey: this.key,
            issues,
          });
        } catch {
          // best-effort trail row — the terminal event below carries the same text
        }
        return await finish({
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: message,
          reply: message,
        });
      }
      destroyReason = 'verification failed';
      const msg = `${this.label}: ${e instanceof Error ? e.message : String(e)}`;
      return await finish({
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: msg,
        reply: msg,
      });
    } finally {
      // teardown must never mask the run's outcome — a destroy failure is a
      // loud lifecycle row, not a replacement thrown error
      try {
        // T11: conditional on this run's attempt stamp — if a successor
        // adopted (and re-stamped) the row, this destroy is a no-op there
        await this.sandboxManager.destroyNodeSandbox(node.id, {
          reason: destroyReason,
          attemptId: node.attemptId ?? undefined,
        });
      } catch (e: unknown) {
        try {
          await this.support.emitLifecycle(
            ctx.flow.id,
            node.id,
            `${this.label}: sandbox teardown failed (${e instanceof Error ? e.message : String(e)}) — the container may be left running`
          );
        } catch {
          // the sweeper reconciles orphaned sandboxes at startup
        }
      }
    }
  }

  /**
   * The mode dispatch (one method owns the switch): agent mode → the
   * verification agent run; command mode → today's exec path, repackaged
   * into the mode-neutral attempt shape.
   */
  private async runVerifyAttempt(
    ctx: FlowCtx,
    node: NodeRow,
    cfg: VerifyDef,
    rawInput: Record<string, unknown>,
    branch: string,
    sandbox: SandboxBinding,
    deadlineAt: number
  ): Promise<VerifyAttempt> {
    if (cfg.verify_mode === VERIFY_MODE.AGENT) {
      return await this.runVerifyAgentAttempt(ctx, node, cfg, branch, sandbox);
    }
    return await this.runVerifyCommand(ctx, node, cfg, rawInput, deadlineAt);
  }

  /**
   * One agent-mode verification attempt: a verification agent run against the
   * live sandbox (the `VerifyAgentRunner` seam), its verdict validated into
   * the fixed envelope, then the `report` field through the SAME contract
   * command mode applies to the `$DEVFLOW_OUTPUT` JSON — no declared schema
   * and a non-empty report is the typed violation, in both verdict
   * polarities (a failed verdict carries its report through the same
   * contract; the mode-invariant rule). The verdict's summary + findings
   * markdown is the human-readable reply and the exhaustion diagnostic.
   */
  private async runVerifyAgentAttempt(
    ctx: FlowCtx,
    node: NodeRow,
    cfg: VerifyDef,
    branch: string,
    sandbox: SandboxBinding
  ): Promise<VerifyAttempt> {
    const { verdict } = await this.agentVerifier.verify({
      ctx,
      node,
      branch,
      baseUrl: sandbox.baseUrl,
      model: cfg.verify_model,
      promptBody: cfg.verify_prompt_body,
      label: this.label,
    });

    // the report contract (command mode's rule, applied to the verdict's report)
    const declared = cfg.output_schema != null && typeof cfg.output_schema === 'object';
    if (!declared && Object.keys(verdict.report).length > 0) {
      throw new OutputContractError({
        nodeKey: this.key,
        issues: [
          'the verification agent produced a report but the node declares no output_schema. Declare one to publish',
        ],
      });
    }
    const report = declared ? this.commandRunner.parseReportThroughContract(cfg, verdict.report) : {};

    const lines = [
      verdict.summary,
      ...verdict.findings.map(f => `- [${f.severity}] ${f.area}: ${f.description} (${f.evidence})`),
    ];
    const diagnostic = lines.join('\n');
    return {
      passed: verdict.passed,
      report,
      diagnostic,
      artifactContent: JSON.stringify(verdict, null, 2),
      artifactMeta: { mode: 'agent', summary: verdict.summary },
      reply: diagnostic, // summary + findings markdown — the human-readable verification report
      fixContext: verdict, // the FULL verdict — the findings reach the fix prompt's {{sb.report}}
    };
  }

  /** One command-mode verify attempt — HOW lives in VerifyCommandRunner
   *  (exec, exit log, report contract); this class owns WHEN. */
  private async runVerifyCommand(
    ctx: FlowCtx,
    node: NodeRow,
    cfg: VerifyDef,
    rawInput: Record<string, unknown>,
    deadlineAt: number
  ): Promise<VerifyAttempt> {
    return await this.commandRunner.execute({ ctx, node, cfg, rawInput, deadlineAt });
  }

}

import { declarativeKindRegistry } from '../../declarativeRegistry';
import type { NodeDefinition } from '../../shared/nodeDefinition';

declarativeKindRegistry.register(
  'verify',
  VerifyDefSchema,
  (row, inst) => new VerifyNode(row, inst) as NodeDefinition<unknown, Record<string, unknown>>
);
