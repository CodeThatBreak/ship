import 'server-only';

import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type RunOutcome } from '../../shared/types/runOutcome';
import { DeclarativeNode } from '../../shared/declarativeNode';
import { ScriptDefSchema, type ScriptDef } from '../../schemas/declarativeSchemas';
import { EVENT_KIND, RUN_STATUS } from '../../../constants/vocabulary';
import { EFFECTS_CONFIG_FIELD } from '../../../constants/effectsConfig';
import { OutputContractError } from '../../../errors/outputContractError';
import { worktreeManager } from '../../../runtime/worktreeLifecycle';
import { workspaceForFlow } from '../../../../git/local/utils/workspaceForFlow';
import { firstLines, headLines, runProcess, tailLines } from './utils/exec';
import {
  SCRIPT_DEFAULT_TIMEOUT_MS,
  SCRIPT_OUTPUT_MAX_BYTES,
} from './constants/scriptLimits';
import { PAYLOAD_DIGEST_MAX_CHARS, digestJsonText } from '../../shared/payloadDigest';
import { ScriptRunInput, scriptOutputContract } from './schema';

/**
 * The declarative local-script node (§4.5): one runtime class per
 * `node_templates` row with kind='script'.
 *
 * Audience is individual devs running DevFlow locally — scripts run with the
 * user's own trust, exactly like `npm run`. Execution is via **execa**
 * (promise API, zombie cleanup, cross-platform) — deliberately not a sandbox.
 * Contract:
 *
 *  - the node's mapped input JSON arrives on stdin AND as `DEVFLOW_INPUT`
 *  - the script writes its output JSON to `$DEVFLOW_OUTPUT` (a file path) —
 *    stdout is NOT an output channel; for node scripts, a top-level `return`
 *    value is written to the file (when defined)
 *  - a declared `output_schema` is required to publish: an output-bearing
 *    script without one fails with an output-contract violation; `{}` is
 *    published only when the script produced nothing (downstream maps address
 *    `nodes.<key>.output.<field>`)
 *  - `timeout_ms` kills the process, non-zero exit fails the node with stderr
 *  - env is allowlisted: PATH/HOME + the declared names + the DevFlow wiring
 */
export class ScriptTemplateNode extends DeclarativeNode<ScriptDef> {
  readonly promptKeys = [] as const;
  readonly order = 1003;
  override readonly retryable = true;

  readonly inputSchema: z.ZodType<Record<string, unknown>>;
  /** the REAL output contract — the declared schema converted to Zod, or the
   *  "must be a JSON object" record when none is declared */
  readonly outputSchema: z.ZodType<Record<string, unknown>>;

  /** no declared input contract — the input is the previous node's output */
  override readonly inheritsParentInput = true;

  override readonly configFields = [
    {
      key: 'runtime',
      label: 'Runtime',
      type: 'select' as const,
      options: [
        { value: 'shell', label: 'shell, POSIX sh (cmd on Windows)' },
        { value: 'node', label: 'node, Node.js' },
        { value: 'python', label: 'python, python3' },
      ],
    },
    {
      key: 'script',
      label: 'Script',
      type: 'text' as const,
      help: 'stdin gets the mapped input JSON; $DEVFLOW_INPUT holds it too. Write the output JSON to the $DEVFLOW_OUTPUT file (node scripts: a top-level `return` is written there)',
    },
    {
      key: 'cwd',
      label: 'Working directory',
      type: 'select' as const,
      help: 'Where the script runs',
      options: [
        { value: 'repo', label: "repo, the repo's local checkout" },
        { value: 'workspace', label: 'workspace, the per-flow workspace clone' },
      ],
    },
    { key: 'timeout_ms', label: 'Timeout (ms)', type: 'number' as const },
    {
      key: 'env',
      label: 'Env allowlist (JSON array)',
      type: 'string' as const,
      help: `e.g. ["CI","NODE_ENV"]. Always available: PATH, HOME`,
    },
    {
      key: 'output_schema',
      label: 'Output schema',
      type: 'ts_output' as const,
      help: 'Required to publish output. The $DEVFLOW_OUTPUT JSON must satisfy it (TS-lite members, same box as the agent node, or a pasted JSON Schema); without a schema the script publishes nothing',
    },
    EFFECTS_CONFIG_FIELD,
  ];

  declare readonly def: ScriptDef;

  constructor(tmpl: { id: string; name: string; description: string | null; config: unknown }, instanceKey?: string) {
    super(tmpl, instanceKey, ScriptDefSchema.parse(tmpl.config ?? {}), 'script');
    this.inputSchema = ScriptRunInput;
    // the DEF-level (catalog) contract — a def-addressed fallback only; runs
    // compile their own from the effective merged config (T21, mirroring the
    // agent kind): an instance-added/removed `output_schema` must govern the
    // run's validation, not the catalog row's
    this.outputSchema = scriptOutputContract(this.def.output_schema, this.label);
  }

  /** The script's output contract: its declared output schema, or free-form. */
  override outputContract(def: Record<string, unknown> = this.def as unknown as Record<string, unknown>): unknown {
    return def.output_schema && typeof def.output_schema === 'object'
      ? def.output_schema
      : { type: 'object', description: 'Free-form JSON object (declare an output schema to constrain it)' };
  }

  async run(ctx: FlowCtx, rawInput: Record<string, unknown>, config: Record<string, unknown>): Promise<RunOutcome> {
    const cfg = this.runConfig(config);
    // the RUN-scoped contract (T21): compiled per run from the effective
    // merged config and threaded to every applyOutcome below, so the
    // persistence parse and the authority's terminal check ride the same
    // contract the publishing rule read `cfg.output_schema` from
    const contract = scriptOutputContract(cfg.output_schema, this.label);
    return this.runScript(ctx, rawInput, cfg, contract);
  }

  /** Restart recovery: a finished run's output file is not persisted — the
   * script must re-run (manual, with the reason the trail shows). */
  async recover(_ctx: FlowCtx, _node: NodeRow, result: AgentRunResult, _note: string): Promise<RecoveryResult> {
    void _note;
    if (result.status !== RUN_STATUS.FINISHED) {
      return { kind: 'manual', reason: `the script run ended with ${result.status}` };
    }
    return { kind: 'manual', reason: "a finished script run's output is not persisted. Retry re-runs the script" };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async runScript(
    ctx: FlowCtx,
    rawInput: Record<string, unknown>,
    cfg: ScriptDef,
    contract: z.ZodType<Record<string, unknown>>
  ): Promise<RunOutcome> {
    const node = await this.node(ctx);
    if (!cfg.script?.trim()) {
      const msg = `${this.label}: no script configured. Set one in the template editor`;
      return await this.applyOutcome(ctx, { status: 'failed', output: {}, event: msg, reply: msg }, { outputSchema: contract });
    }

    await this.markRunning(ctx, { ...rawInput, mapped: true });

    let cwd: string;
    try {
      cwd = await this.workingDir(ctx, cfg, node.id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return await this.applyOutcome(ctx, { status: 'failed', output: {}, event: msg, reply: msg }, { outputSchema: contract });
    }

    const outPath = path.join(os.tmpdir(), `devflow-out-${node.id}-${Date.now()}.json`);
    const inputJson = JSON.stringify(rawInput ?? {});
    const env = this.childEnv(cfg, inputJson, outPath);
    const [bin, args] = this.command(cfg);
    // the effective timeout, computed once (T28): `timeout_ms: 0` means the
    // 120 s fallback — the run and the timeout message must name the same value
    const effectiveTimeoutMs = cfg.timeout_ms > 0 ? cfg.timeout_ms : SCRIPT_DEFAULT_TIMEOUT_MS;

    // The process run lives INSIDE the try/finally (T28): a launch failure
    // (missing binary, maxBuffer overflow) fails the node through the one
    // persistence path below AND still removes the $DEVFLOW_OUTPUT temp file.
    try {
      const result = await runProcess(bin, args, {
        input: inputJson,
        timeoutMs: effectiveTimeoutMs,
        cwd,
        env,
      });

      await this.support.emit(
        ctx.flow.id,
        node.id,
        'log',
        `${this.label}: ${bin} exited ${result.exitCode} (${((result.durationMs ?? 0) / 1000).toFixed(1)}s)${result.timedOut ? 'Killed after timeout' : ''}`,
        {
          exitCode: result.exitCode,
          // bounded tails (T28): last 20 lines, each line capped
          stdout_tail: tailLines(result.stdout),
          stderr_tail: tailLines(result.stderr),
        }
      );
      if (result.timedOut) {
        throw new Error(`script exceeded the ${effectiveTimeoutMs}ms timeout and was killed`);
      }
      if (result.exitCode !== 0) {
        // stderr: the diagnostic (syntax error message, thrown Error, …) sits at
        // the TOP — the tail is framework stack + the Node version banner, which
        // hides the real cause. stdout: keep the tail (diagnostics only — the
        // output rides the $DEVFLOW_OUTPUT file).
        const tail = headLines(result.stderr) || firstLines(result.stdout) || '(no output)';
        throw new Error(`script exited with code ${result.exitCode}\n${tail}`);
      }
      // Output resolution: the $DEVFLOW_OUTPUT file ONLY — stdout is not an
      // output channel. A missing or empty file means the script produced
      // NOTHING: publish the empty output (applyOutcome validates it against
      // the contract — a declared schema rejects {} when it requires fields).
      const declaredSchema = cfg.output_schema != null && typeof cfg.output_schema === 'object';
      const raw = this.readOutputFile(outPath);
      if (raw == null) {
        return await this.applyOutcome(ctx, await this.finish(ctx, {}, result.stdout), { outputSchema: contract });
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // the script produced something invalid — a contract violation, typed
        throw new OutputContractError({
          nodeKey: this.key,
          issues: ["the script's $DEVFLOW_OUTPUT did not contain valid JSON"],
        });
      }
      if (!declaredSchema) {
        // the publishing rule: no declared schema ⇒ nothing is published —
        // even valid output stays unpublished until the author declares one
        throw new OutputContractError({
          nodeKey: this.key,
          issues: ['the script produced output but declares no output_schema. Declare one to publish'],
        });
      }
      return await this.applyOutcome(ctx, await this.finish(ctx, parsed as Record<string, unknown>, result.stdout), {
        outputSchema: contract,
      });
    } catch (e: unknown) {
      if (e instanceof OutputContractError) {
        // the typed event first (the trail explains the refusal), then the
        // failed terminal through the one persistence path
        const issues = [...e.issues];
        const message = `${this.label}: ${e.issues[0] ?? 'output contract violation'}`;
        await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.OUTPUT_CONTRACT_VIOLATION, message, {
          nodeKey: this.key,
          issues,
        });
        return await this.applyOutcome(
          ctx,
          {
            status: 'failed',
            output: {},
            event: `${this.label} failed. Output contract violation`,
            reply: message,
          },
          { outputSchema: contract }
        );
      }
      const msg = `${this.label}: ${e instanceof Error ? e.message : String(e)}`;
      return await this.applyOutcome(
        ctx,
        {
          status: 'failed',
          output: {},
          event: `${this.label} failed`,
          reply: msg,
        },
        { outputSchema: contract }
      );
    } finally {
      rmSync(outPath, { force: true });
    }
  }

  private async finish(ctx: FlowCtx, output: Record<string, unknown>, stdout: string): Promise<RunOutcome> {
    void ctx;
    // the central approval gate (NodeDefinition.applyOutcome) holds a
    // successful outcome when the flow's gate is on — the kind always returns
    // `done` for a finished script
    return {
      status: 'done',
      output,
      // Display copies are capped (T28, http-node discipline): the artifact
      // content and reply truncate with a marker past the shared payload
      // cap; the published `output` object above stays the full parsed value
      // (its size is already bounded by SCRIPT_OUTPUT_MAX_BYTES on the file).
      artifact: {
        kind: 'json',
        content: digestJsonText(output),
        meta: { stdout: stdout.slice(0, PAYLOAD_DIGEST_MAX_CHARS) },
      },
      event: `${this.label} output ready`,
      eventData: { output_format: 'json' },
      reply: '```json\n' + digestJsonText(output) + '\n```',
    };
  }

  /** Output resolution: the $DEVFLOW_OUTPUT file ONLY. Returns null when the
   *  file is missing or empty — the script produced nothing. */
  private readOutputFile(outPath: string): string | null {
    if (!existsSync(outPath)) return null;
    // Cap BEFORE reading (T28): the file is parsed JSON, so truncating it
    // would corrupt the artifact — an oversized output fails typed (loud)
    // instead of being stored or parsed partially.
    if (statSync(outPath).size > SCRIPT_OUTPUT_MAX_BYTES) {
      throw new OutputContractError({
        nodeKey: this.key,
        issues: [
          `the script's $DEVFLOW_OUTPUT exceeded the ${SCRIPT_OUTPUT_MAX_BYTES}-byte cap. Reduce the output size`,
        ],
      });
    }
    const content = readFileSync(outPath, 'utf8');
    return content.trim() ? content : null;
  }

  /** The script's working directory: the repo checkout, or the flow workspace clone. */
  private async workingDir(ctx: FlowCtx, cfg: ScriptDef, nodeId: string | null = null): Promise<string> {
    if (cfg.cwd === 'workspace') {
      const ws = await workspaceForFlow(ctx.flow.id);
      if (ws && existsSync(ws)) return ws;
      // explicitly asked for the flow workspace but no agent step created it
      // yet — ensure it the same way an unpinned agent run does (script-only
      // flows are first-class); when worktrees can't apply, keep the old error
      const branch = ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx);
      const binding = await worktreeManager.ensureFlowWorktree(ctx, branch, { nodeId });
      if (!binding.dir) return this.legacyWorkspaceError(); // worktrees can't apply (cloud mode)
      return binding.dir;
    }
    const lp = this.ctxHelper.localPath(ctx);
    if (!lp) {
      throw new Error(
        `${this.label} runs with cwd=repo but its repo has no local path configured. Register one on the Settings page, or set cwd=workspace`
      );
    }
    return lp;
  }

  /** Today's pre-ensure behavior, kept for modes where worktrees can't apply (cloud). */
  private legacyWorkspaceError(): never {
    throw new Error(
      `${this.label}: no workspace clone for this flow. Set cwd=repo, or run/re-run an agent step first (the workspace exists once the flow clones locally)`
    );
  }

  /**
   * Allowlisted child env: PATH + HOME always, then the declared names, then
   * the DevFlow wiring (mapped input on stdin AND in $DEVFLOW_INPUT).
   */
  private childEnv(cfg: ScriptDef, inputJson: string, outPath: string): Record<string, string> {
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
    env.DEVFLOW_INPUT = inputJson;
    env.DEVFLOW_OUTPUT = outPath;
    return env;
  }

  private command(cfg: ScriptDef): [string, string[]] {
    switch (cfg.runtime) {
      case 'node':
        // Wrap in an async function so a top-level `return` is legal; the
        // returned value IS the output JSON — written to the $DEVFLOW_OUTPUT
        // file (stdout is not an output channel). Scripts that write the file
        // themselves are unaffected; an explicit `return` overwrites it.
        return [
          'node',
          [
            '-e',
            `async function __devflowMain() {\n${cfg.script}\n}\n` +
              "__devflowMain().then((v) => { const out = process.env.DEVFLOW_OUTPUT; if (v !== undefined && out) require('node:fs').writeFileSync(out, JSON.stringify(v)); })",
          ],
        ];
      case 'python':
        return [process.platform === 'win32' ? 'python' : 'python3', ['-c', cfg.script]];
      case 'shell':
      default:
        return process.platform === 'win32' ? ['cmd', ['/d', '/s', '/c', cfg.script]] : ['sh', ['-c', cfg.script]];
    }
  }
}

import { declarativeKindRegistry } from '../../declarativeRegistry';
import type { NodeDefinition } from '../../shared/nodeDefinition';

declarativeKindRegistry.register(
  'script',
  ScriptDefSchema,
  (row, inst) => new ScriptTemplateNode(row, inst) as NodeDefinition<unknown, Record<string, unknown>>
);
