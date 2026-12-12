import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import { type FlowCtx, type RunOutcome } from '../../shared/nodeSharedExports';
import { DeclarativeNode } from '../../shared/declarativeNode';
import { VerifyDefSchema, type VerifyDef } from '../../schemas/declarativeSchemas';
import { EVENT_KIND } from '../../../constants/vocabulary';
import { EFFECTS_CONFIG_FIELD } from '../../../constants/effectsConfig';
import { NODE_RUN_STATUS } from '../../../../../constants/flow';
import { OutputContractError } from '../../../errors/outputContractError';
import { worktreeManager as pinnedWorktreeManager } from '../../../runtime/worktreeLifecycle';
import type { WorktreeManager } from '../../../runtime/worktreeLifecycle/worktreeManager';
import type { WorktreeBinding } from '../../../runtime/worktreeLifecycle/types/worktreeBinding';
import { sandboxManager as pinnedSandboxManager } from '../../../runtime/sandboxes/sandboxRuntime';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { ExecResult, SandboxSpec } from '../../../runtime/sandboxes/types/sandboxTypes';
import { SANDBOX_CPUS_DEFAULT, SANDBOX_MEMORY_MB_DEFAULT } from '../../../runtime/sandboxes/constants/sandboxLimits';
import { withHeartbeat } from '../../../runtime/sandboxes/utils/withHeartbeat';
import { AGENT_TOOL, AGENT_TOOL_DESCRIPTORS } from '../../../agentTools/constants/agentTools';
import type { ToolDescriptor } from '../../../agentTools/types/tools';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { headLines, firstLines } from '../script/utils/exec';
import { VerifyRunInput, VerifyProgressSchema, VerifyOutputSchema, verifyReportContract, type VerifyProgress } from './schema';
import { VERIFY_PROGRESS_ARTIFACT, VERIFY_REPORT_ARTIFACT, VERIFY_OUTPUT_PATH } from './constants/verifyVocabulary';

/**
 * The declarative verify node (verify-sandbox-node plan Task 2.4): one runtime
 * class per `node_templates` row with kind='verify'. Script mode — the
 * author's `verify_command` runs inside an isolated Docker sandbox provisioned
 * from the flow's worktree, with the mapped input in `$DEVFLOW_INPUT` and the
 * report JSON written to `$DEVFLOW_OUTPUT`.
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
 *
 * Must never: run the verify command outside the sandbox; re-arm the deadline
 * on a resume; leave a sandbox alive after the node terminal.
 */
export class VerifyNode extends DeclarativeNode<VerifyDef> {
  readonly promptKeys = [] as const; // script mode runs no agent
  readonly order = 1004; // after the script kind's 1003
  override readonly retryable = true;

  /** no declared input contract — the input is the previous node's output */
  override readonly inheritsParentInput = true;

  readonly inputSchema = VerifyRunInput;
  /** the persisted `output` envelope — the `report` field's own contract is
   *  validated at run time against the declared `output_schema` */
  readonly outputSchema = VerifyOutputSchema;

  override readonly configFields = [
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
    { key: 'timeout_ms', label: 'Timeout (ms)', type: 'number' as const },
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
    } = {}
  ) {
    super(tmpl, instanceKey, VerifyDefSchema.parse(tmpl.config ?? {}), 'verify', services.support, services.ctxHelper);
    this.templateRowId = tmpl.id;
    this.sandboxManager = services.sandboxManager ?? pinnedSandboxManager;
    this.worktrees = services.worktreeManager ?? pinnedWorktreeManager;
  }

  /**
   * The kind's tool allowlist: `read_flow_state` + `report_failure` + the
   * sandbox trio (`sandbox_exec` / `sandbox_logs` / `sandbox_http`) — every
   * sandbox tool resolves only the authenticated attempt's own node, so an
   * agent can never reach another node's or another flow's sandbox.
   * Script-mode runs call no tools themselves; the trio serves the fix runs
   * (Phase 4) and any future agent-mode verification.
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
    if (!cfg.verify_command.trim()) {
      const msg = `${this.label}: no verify_command configured. Set one in the template editor`;
      return await this.applyOutcome(ctx, { status: NODE_RUN_STATUS.FAILED, output: {}, event: msg, reply: msg });
    }

    await this.markRunning(ctx, { ...rawInput, mapped: true });

    // the worktree the sandbox bind-mounts (cloud mode has none — loud, never a fallback)
    let binding: WorktreeBinding;
    try {
      const input = VerifyRunInput.parse(rawInput ?? {});
      const branch = input.branchName ?? ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx);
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
      await this.persistProgress(ctx, node.id, { ...progress, phase: 'verifying' });

      // stdin is not piped through docker exec in v1 — the env var is the channel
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
      await this.emitVerifyLog(ctx, node.id, result);

      if (result.timedOut) {
        destroyReason = 'verify command timed out';
        const msg = `${this.label}: verify command exceeded the timeout and was killed`;
        return await this.applyOutcome(ctx, {
          status: NODE_RUN_STATUS.FAILED,
          output: {},
          event: `${this.label} failed`,
          reply: msg,
        });
      }
      if (result.exitCode !== 0) {
        destroyReason = 'verify command failed';
        // stderr's head carries the diagnostic (the script node's rule); the
        // honest verdict rides the output as passed: false
        const tail = headLines(result.stderr) || firstLines(result.stdout) || '(no output)';
        const msg = `${this.label}: verify command exited with code ${result.exitCode}\n${tail}`;
        return await this.applyOutcome(ctx, {
          status: NODE_RUN_STATUS.FAILED,
          output: { passed: false },
          event: `${this.label} verification failed`,
          reply: msg,
        });
      }

      const report = this.resolveReport(cfg, await this.readReportFile(node.id));
      return await this.applyOutcome(ctx, {
        status: NODE_RUN_STATUS.DONE,
        output: { passed: true, sandboxId: sandbox.sandboxId, baseUrl: sandbox.baseUrl, report },
        artifact: {
          kind: VERIFY_REPORT_ARTIFACT,
          content: JSON.stringify(report, null, 2),
          meta: { exitCode: result.exitCode },
        },
        event: `${this.label} verification passed`,
        reply: '```json\n' + JSON.stringify(report, null, 2) + '\n```',
      });
    } catch (e: unknown) {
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

  /** The verify command's exit log — exit code + output tails (the script node's emit style). */
  private async emitVerifyLog(ctx: FlowCtx, nodeId: string, result: ExecResult): Promise<void> {
    await this.support.emit(
      ctx.flow.id,
      nodeId,
      EVENT_KIND.LOG,
      `${this.label}: verify command exited ${result.exitCode} (${((result.durationMs ?? 0) / 1000).toFixed(1)}s)${result.timedOut ? ' (killed after timeout)' : ''}`,
      {
        exitCode: result.exitCode,
        stdout_tail: result.stdout.trim().split('\n').slice(-20).join('\n'),
        stderr_tail: result.stderr.trim().split('\n').slice(-20).join('\n'),
      }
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
