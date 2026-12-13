import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import { type FlowCtx, type RunOutcome } from '../../shared/nodeSharedExports';
import { DeclarativeNode } from '../../shared/declarativeNode';
import { VerifyDefSchema, type VerifyDef } from '../../schemas/declarativeSchemas';
import { EVENT_KIND } from '../../../constants/vocabulary';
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
import type { ExecResult, SandboxBinding, SandboxSpec } from '../../../runtime/sandboxes/types/sandboxTypes';
import { SANDBOX_CPUS_DEFAULT, SANDBOX_MEMORY_MB_DEFAULT } from '../../../runtime/sandboxes/constants/sandboxLimits';
import { withHeartbeat } from '../../../runtime/sandboxes/utils/withHeartbeat';
import { AGENT_TOOL, AGENT_TOOL_DESCRIPTORS } from '../../../agentTools/constants/agentTools';
import type { ToolDescriptor } from '../../../agentTools/types/tools';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { headLines, firstLines } from '../script/utils/exec';
import { VerifyRunInput, VerifyProgressSchema, VerifyOutputSchema, verifyReportContract, type VerifyProgress } from './schema';
import {
  VERIFY_PROGRESS_ARTIFACT,
  VERIFY_REPORT_ARTIFACT,
  VERIFY_OUTPUT_PATH,
  VERIFY_AGENT_PROMPT_KEY,
} from './constants/verifyVocabulary';
import { VerifyFixRunner } from './verifyFixRunner';
import { VerifyAgentRunner } from './verifyAgentRunner';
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
 *    precedent) and an already-elapsed one fails without provisioning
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
 * on a resume; leave a sandbox alive after the node terminal; publish over a
 * superseded run (a RunSupersededError ends the loop quietly — the
 * superseding claim owns the terminal).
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
  /** the verify node rows' `type` value — scopes the progress artifact lookups */
  private readonly templateRowId: string;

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
    } = {}
  ) {
    super(tmpl, instanceKey, VerifyDefSchema.parse(tmpl.config ?? {}), 'verify', services.support, services.ctxHelper);
    this.templateRowId = tmpl.id;
    this.sandboxManager = services.sandboxManager ?? pinnedSandboxManager;
    this.worktrees = services.worktreeManager ?? pinnedWorktreeManager;
    // the PipelineNode→GateFixRunner pattern: construct the default runner from
    // the node's own injected support/helper (their pin defaults fill gaps)
    this.fixRunner = services.verifyFixRunner ?? new VerifyFixRunner(services.support, undefined, services.ctxHelper);
    this.agentVerifier =
      services.verifyAgentRunner ?? new VerifyAgentRunner(services.support, undefined, services.ctxHelper);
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
    if (cfg.verify_mode !== VERIFY_MODE.AGENT && !cfg.verify_command.trim()) {
      const msg = `${this.label}: no verify_command configured. Set one in the template editor`;
      return await this.applyOutcome(ctx, { status: NODE_RUN_STATUS.FAILED, output: {}, event: msg, reply: msg });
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
      return await this.applyOutcome(ctx, {
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: `${this.label} failed`,
        reply: msg,
      });
    }
    if (binding.dir == null) {
      const msg = `${this.label}: verification sandboxes are local-mode only (cloud sandboxes are not supported yet)`;
      return await this.applyOutcome(ctx, {
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: `${this.label} failed`,
        reply: msg,
      });
    }
    const worktreeDir = binding.dir;

    // load-or-arm the durable deadline (the GateWaitLoop precedent): a fresh
    // run arms the window once; a resume keeps the original window — and an
    // already-elapsed one fails without provisioning anything
    const loaded = await this.loadProgress(ctx);
    if (loaded != null && loaded.deadlineAt != null && Date.now() > loaded.deadlineAt) {
      const msg = `${this.label}: verify timed out (the ${cfg.timeout_ms}ms deadline elapsed before this run). Retry the verify node`;
      return await this.applyOutcome(ctx, {
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: `${this.label} failed`,
        reply: msg,
      });
    }
    const deadlineAt = loaded?.deadlineAt ?? Date.now() + cfg.timeout_ms; // null until armed — a fresh run arms it
    const progress: VerifyProgress =
      loaded == null || loaded.deadlineAt == null
        ? VerifyProgressSchema.parse({ phase: 'provisioning', deadlineAt, lastEvent: null })
        : loaded;
    if (loaded == null || loaded.deadlineAt == null) {
      await this.persistProgress(ctx, node.id, progress);
    }

    const spec = this.buildSpec(cfg, worktreeDir);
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
        })
      );
      progress.phase = 'verifying';
      await this.persistProgress(ctx, node.id, progress);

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
          const msg = `${this.label}: verify timed out (the ${cfg.timeout_ms}ms deadline elapsed). Retry the verify node`;
          return await this.applyOutcome(ctx, {
            status: NODE_RUN_STATUS.FAILED,
            output: {},
            event: `${this.label} failed`,
            reply: msg,
          });
        }
        const attempt = await this.runVerifyAttempt(ctx, node, cfg, rawInput, branch, sandbox, deadlineAt);
        if (attempt.passed) {
          return await this.applyOutcome(ctx, {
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
          return await this.applyOutcome(ctx, {
            status: NODE_RUN_STATUS.DONE,
            output: { passed: false, sandboxId: sandbox.sandboxId, baseUrl: sandbox.baseUrl, report: attempt.report },
            artifact: {
              kind: VERIFY_REPORT_ARTIFACT,
              content: attempt.artifactContent,
              meta: attempt.artifactMeta,
            },
            event: msg,
            reply: msg,
          });
        }
        if (fixes >= maxFixAttempts) {
          destroyReason = 'verify command failed';
          // the diagnostic carries the tail (command: output heads; agent: summary + findings)
          const tail = attempt.diagnostic || '(no output)';
          const msg = `${this.label}: verification still failing after ${maxFixAttempts} fix run(s)`;
          return await this.applyOutcome(ctx, {
            status: NODE_RUN_STATUS.FAILED,
            output: { passed: false },
            event: msg,
            reply: `${msg}\n${tail}`,
          });
        }
        fixes++;
        progress.fixes = fixes;
        // the budget + fixing phase persist BEFORE the fix run — a crash mid-fix
        // never re-spends it, and the tracker reads the loop's phase from
        // durable state instead of inferring it from event ordering
        progress.phase = 'fixing';
        await this.persistProgress(ctx, node.id, progress);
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
        await this.persistProgress(ctx, node.id, progress);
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
        await this.persistProgress(ctx, node.id, progress);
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
        await this.support.emit(
          ctx.flow.id,
          node.id,
          EVENT_KIND.OUTPUT_CONTRACT_VIOLATION,
          `${this.label}: ${e.detail.message}`,
          {
            nodeKey: this.key,
            code: e.code,
            issues: e.detail.issues,
          }
        );
        return await this.applyOutcome(ctx, {
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: `${this.label} failed. Output contract violation`,
          reply: e.detail.message,
        });
      }
      if (e instanceof AgentReplySignal) {
        // the verifier asked a question instead of judging — it has not
        // verified: loud, retryable, never a silent pass
        destroyReason = 'verification agent asked a question';
        const message = `${this.label}: the verification agent asked a question instead of returning a verdict: ${e.reply.message}`;
        await this.support.emitLifecycle(ctx.flow.id, node.id, message);
        return await this.applyOutcome(ctx, {
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: `${this.label} failed`,
          reply: message,
        });
      }
      if (e instanceof OutputContractError) {
        // the typed event first (the trail explains the refusal), then the
        // failed terminal through the one persistence path
        destroyReason = 'verify command produced an invalid report';
        const issues = [...e.issues];
        const message = `${this.label}: ${e.issues[0] ?? 'output contract violation'}`;
        await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.OUTPUT_CONTRACT_VIOLATION, message, {
          nodeKey: this.key,
          issues,
        });
        return await this.applyOutcome(ctx, {
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: `${this.label} failed. Output contract violation`,
          reply: message,
        });
      }
      destroyReason = 'verification failed';
      const msg = `${this.label}: ${e instanceof Error ? e.message : String(e)}`;
      return await this.applyOutcome(ctx, {
        status: NODE_RUN_STATUS.FAILED,
        output: {},
        event: `${this.label} failed`,
        reply: msg,
      });
    } finally {
      await this.sandboxManager.destroyNodeSandbox(node.id, { reason: destroyReason });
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
    const report = declared ? this.parseReportThroughContract(cfg, verdict.report) : {};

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

  /**
   * One command-mode verify attempt (the Phase-2 exec/verdict/report block,
   * extracted for the fix loop): exec the verify command, emit its exit log,
   * then read + contract-resolve the report on the passed path. `timedOut`
   * and non-zero exits map INSIDE to `passed: false` with the reason captured
   * in the attempt (the loop builds its failure context from it); contract
   * violations still throw `OutputContractError` (the typed path). Stdin is
   * not piped through docker exec in v1 — the env var is the channel.
   * Repackaged into the mode-neutral attempt shape (Task 3.1).
   */
  private async runVerifyCommand(
    ctx: FlowCtx,
    node: NodeRow,
    cfg: VerifyDef,
    rawInput: Record<string, unknown>,
    deadlineAt: number
  ): Promise<VerifyAttempt> {
    const result = await withHeartbeat(
      this.support,
      node.id,
      this.sandboxManager.execInNode({
        nodeId: node.id,
        command: ['sh', '-lc', cfg.verify_command],
        opts: {
          env: { DEVFLOW_INPUT: JSON.stringify(rawInput ?? {}), DEVFLOW_OUTPUT: VERIFY_OUTPUT_PATH },
          timeoutMs: Math.max(deadlineAt - Date.now(), 1),
        },
      })
    );
    await this.emitVerifyLog(ctx, node.id, result, node.attemptId);
    if (result.timedOut || result.exitCode !== 0) {
      return {
        passed: false,
        report: {},
        diagnostic: headLines(result.stderr) || firstLines(result.stdout) || '(no output)',
        artifactContent: JSON.stringify({}, null, 2),
        artifactMeta: { exitCode: result.exitCode },
        reply: '```json\n' + JSON.stringify({}, null, 2) + '\n```',
        fixContext: {},
      };
    }
    const report = this.resolveReport(cfg, await this.readReportFile(node.id));
    const reportJson = JSON.stringify(report, null, 2);
    return {
      passed: true,
      report,
      diagnostic: '',
      artifactContent: reportJson,
      artifactMeta: { exitCode: result.exitCode },
      reply: '```json\n' + reportJson + '\n```',
      fixContext: report,
    };
  }

  /**
   * The verify command's exit log — exit code, duration, timeout flag + output
   * tails (the script node's emit style). The values the UI extracts
   * (`durationMs`, `timedOut`) ride `data`; the code carries the
   * classification, the attempt id the node's attempt scope.
   */
  private async emitVerifyLog(ctx: FlowCtx, nodeId: string, result: ExecResult, attemptId?: string | null): Promise<void> {
    await this.support.emit(
      ctx.flow.id,
      nodeId,
      EVENT_KIND.LOG,
      `${this.label}: verify command exited ${result.exitCode} (${((result.durationMs ?? 0) / 1000).toFixed(1)}s)${result.timedOut ? ' (killed after timeout)' : ''}`,
      {
        exitCode: result.exitCode,
        durationMs: result.durationMs,
        timedOut: result.timedOut,
        stdout_tail: result.stdout.trim().split('\n').slice(-20).join('\n'),
        stderr_tail: result.stderr.trim().split('\n').slice(-20).join('\n'),
      },
      undefined,
      { code: EVENT_CODE.VERIFY_ATTEMPT_FINISHED, attemptId: attemptId ?? undefined }
    );
  }

  /** Read the report back — `$DEVFLOW_OUTPUT` is the only output channel.
   *  Returns null when the file is missing or empty (the command produced nothing). */
  private async readReportFile(nodeId: string): Promise<string | null> {
    const cat = await this.sandboxManager.execInNode({ nodeId, command: ['cat', VERIFY_OUTPUT_PATH] });
    return cat.stdout.trim() ? cat.stdout : null;
  }

  /**
   * The report contract (the script node's publishing rule, applied to the
   * `report` field): a present file must parse as JSON AND carry a declared
   * `output_schema`; a missing/empty file publishes `{}` — the declared schema
   * (when there is one) governs whether that is valid. Every violation throws
   * `OutputContractError` (the typed path).
   */
  private resolveReport(cfg: VerifyDef, raw: string | null): Record<string, unknown> {
    const declared = cfg.output_schema != null && typeof cfg.output_schema === 'object';
    if (raw == null) {
      return declared ? this.parseReportThroughContract(cfg, {}) : {};
    }
    const parsed = this.parseJsonReport(raw);
    if (!declared) {
      throw new OutputContractError({
        nodeKey: this.key,
        issues: ['the verify command produced a report but declares no output_schema. Declare one to publish'],
      });
    }
    return this.parseReportThroughContract(cfg, parsed);
  }

  private parseJsonReport(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      throw new OutputContractError({
        nodeKey: this.key,
        issues: ["the verify command's $DEVFLOW_OUTPUT did not contain valid JSON"],
      });
    }
  }

  private parseReportThroughContract(cfg: VerifyDef, report: unknown): Record<string, unknown> {
    const parsed = verifyReportContract(cfg.output_schema, this.label).safeParse(report);
    if (!parsed.success) {
      throw new OutputContractError({
        nodeKey: this.key,
        issues: parsed.error.issues.map(i => `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}`),
      });
    }
    return parsed.data;
  }

  /** The sandbox spec from the merged config + the flow worktree (the
   *  declared env names allowlisted out of the server env — the script node's
   *  `child_env` rule; `DEVFLOW_INPUT`/`DEVFLOW_OUTPUT` ride the exec call
   *  only, never the container env). */
  private buildSpec(cfg: VerifyDef, worktreeDir: string): SandboxSpec {
    return {
      image: cfg.image,
      worktreeDir,
      containerPort: cfg.app_port,
      runCommand: this.shellArgv(cfg.run_command),
      installCommand: cfg.install_command.trim() === '' ? null : this.shellArgv(cfg.install_command),
      env: this.sandboxEnv(cfg),
      cpus: SANDBOX_CPUS_DEFAULT,
      memoryMb: SANDBOX_MEMORY_MB_DEFAULT,
    };
  }

  /** Split an authored command string into argv (whitespace tokens — the
   *  config author owns the string, the script node's trust level; quoting
   *  magic is out of scope in v1). */
  private shellArgv(command: string): string[] {
    return command.trim().split(/\s+/).filter(Boolean);
  }

  /** Allowlisted container env: PATH + HOME always, then the declared names. */
  private sandboxEnv(cfg: VerifyDef): Record<string, string> {
    const declared = (cfg.env ?? []).map(s => String(s).trim()).filter(Boolean);
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
    };
    for (const name of declared) {
      if (!(name in env)) {
        const v = process.env[name];
        if (v !== undefined) env[name] = v;
      }
    }
    return env;
  }

  /**
   * The durable run progress (the GateProgressStore precedent, private here —
   * one class per file): persisted as the `VERIFY_PROGRESS_ARTIFACT` meta,
   * Zod-validated on both write and read, so a resume keeps the armed
   * deadline instead of re-arming it.
   */
  private async loadProgress(ctx: FlowCtx): Promise<VerifyProgress | null> {
    const art = await this.support.latestArtifact(ctx.flow.id, VERIFY_PROGRESS_ARTIFACT, {
      nodeType: this.templateRowId,
    });
    if (!art?.meta) return null;
    return VerifyProgressSchema.parse(art.meta);
  }

  private async persistProgress(ctx: FlowCtx, nodeId: string, progress: VerifyProgress): Promise<void> {
    await this.support.saveArtifact(
      nodeId,
      ctx.flow.id,
      VERIFY_PROGRESS_ARTIFACT,
      JSON.stringify(progress),
      VerifyProgressSchema.parse(progress)
    );
  }
}

import { declarativeKindRegistry } from '../../declarativeRegistry';
import type { NodeDefinition } from '../../shared/nodeDefinition';

declarativeKindRegistry.register(
  'verify',
  VerifyDefSchema,
  (row, inst) => new VerifyNode(row, inst) as NodeDefinition<unknown, Record<string, unknown>>
);
