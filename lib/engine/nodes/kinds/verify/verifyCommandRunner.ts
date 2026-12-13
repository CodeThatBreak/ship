import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import { EVENT_KIND } from '../../../constants/vocabulary';
import { EVENT_CODE } from '@/constants/eventCodes';
import { OutputContractError } from '../../../errors/outputContractError';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { ExecResult } from '../../../runtime/sandboxes/types/sandboxTypes';
import { withHeartbeat } from '../../../runtime/sandboxes/utils/withHeartbeat';
import { headLines, firstLines } from '../script/utils/exec';
import type { VerifyDef } from '../../schemas/declarativeSchemas';
import { verifyReportContract } from './schema';
import { VERIFY_OUTPUT_PATH } from './constants/verifyVocabulary';
import type { VerifyAttempt } from './types/verifyAttempt';

/**
 * VerifyCommandRunner — HOW one command-mode verification attempt happens
 * (the VerifyAgentRunner analog for agent mode): exec the verify command in
 * the sandbox under heartbeat, emit its exit log, and resolve the report
 * through the declared output contract. The node's loop owns WHEN and what
 * the attempt means; this class owns the exec/report plumbing. Extracted
 * from VerifyNode (the class-size ceiling is shrink-only).
 *
 * The report contract lives here because it is mode-invariant plumbing:
 * agent mode validates its verdict's `report` through the same
 * {@link parseReportThroughContract} — one publishing rule, one owner.
 */
export class VerifyCommandRunner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly sandboxes: SandboxManager,
    private readonly nodeKey: string,
    private readonly label: string
  ) {}

  /** One command-mode attempt: exec, exit log, then the report contract on
   *  the passed path. `timedOut`/non-zero map to `passed: false` with the
   *  diagnostic captured in the attempt (artifact + fix context); contract
   *  violations throw `OutputContractError` (the node's typed path). */
  async execute(args: {
    ctx: FlowCtx;
    node: NodeRow;
    cfg: VerifyDef;
    rawInput: Record<string, unknown>;
    deadlineAt: number;
  }): Promise<VerifyAttempt> {
    const { ctx, node, cfg, rawInput, deadlineAt } = args;
    // T15: clear any stale report BEFORE the attempt starts — `$DEVFLOW_OUTPUT`
    // is a fixed path inside a reused container (the fix loop restarts, never
    // recreates), so without this a post-fix attempt that writes nothing would
    // `cat` the PREVIOUS attempt's report and fabricate a pass. A failed clear
    // throws (loud failed terminal) rather than risk reading stale output.
    const cleared = await this.sandboxes.execInNode({ nodeId: node.id, command: ['rm', '-f', VERIFY_OUTPUT_PATH] });
    if (cleared.exitCode !== 0 || cleared.timedOut) {
      throw new Error(
        `${this.label}: could not clear the stale verify report at ${VERIFY_OUTPUT_PATH} before this attempt (exit ${cleared.exitCode}${cleared.timedOut ? ', timed out' : ''}) — refusing to run against a possibly stale $DEVFLOW_OUTPUT`
      );
    }
    const result = await withHeartbeat(
      this.support,
      node.id,
      this.sandboxes.execInNode({
        nodeId: node.id,
        command: ['sh', '-lc', cfg.verify_command],
        opts: {
          env: { DEVFLOW_INPUT: JSON.stringify(rawInput ?? {}), DEVFLOW_OUTPUT: VERIFY_OUTPUT_PATH },
          timeoutMs: Math.max(deadlineAt - Date.now(), 1),
        },
      })
    );
    await this.emitExitLog(ctx, node.id, result, node.attemptId);
    if (result.timedOut || result.exitCode !== 0) {
      const diagnostic = headLines(result.stderr) || firstLines(result.stdout) || '(no output)';
      return {
        passed: false,
        report: {},
        diagnostic,
        // the diagnostic rides the artifact (verdict card) and the fix
        // context (the fix agent's {{sb.report}}) — not only the log tails
        artifactContent: JSON.stringify({ exitCode: result.exitCode, timedOut: result.timedOut, diagnostic }, null, 2),
        artifactMeta: { exitCode: result.exitCode, timedOut: result.timedOut },
        reply: diagnostic,
        fixContext: { exitCode: result.exitCode, timedOut: result.timedOut, diagnostic },
      };
    }
    const report = await this.readAndResolveReport(cfg, node.id);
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

  /** The mode-invariant report contract: validate a report value against
   *  the declared `output_schema` (agent mode's verdict report rides this
   *  too). Violations throw `OutputContractError` with per-path issues. */
  parseReportThroughContract(cfg: VerifyDef, report: unknown): Record<string, unknown> {
    const parsed = verifyReportContract(cfg.output_schema, this.label).safeParse(report);
    if (!parsed.success) {
      throw new OutputContractError({
        nodeKey: this.nodeKey,
        issues: parsed.error.issues.map(i => `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}`),
      });
    }
    return parsed.data;
  }

  /** The verify command's exit log — exit code, duration, timeout flag +
   *  output tails. The values the UI extracts (`durationMs`, `timedOut`)
   *  ride `data`; the code carries the classification. */
  private async emitExitLog(ctx: FlowCtx, nodeId: string, result: ExecResult, attemptId?: string | null): Promise<void> {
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

  /** Read `$DEVFLOW_OUTPUT` back (the only output channel) and resolve it
   *  through the report contract. Missing/empty publishes `{}` — the
   *  declared schema (when there is one) governs whether that is valid. */
  private async readAndResolveReport(cfg: VerifyDef, nodeId: string): Promise<Record<string, unknown>> {
    const cat = await this.sandboxes.execInNode({ nodeId, command: ['cat', VERIFY_OUTPUT_PATH] });
    const raw = cat.stdout.trim() ? cat.stdout : null;
    const declared = cfg.output_schema != null && typeof cfg.output_schema === 'object';
    if (raw == null) {
      return declared ? this.parseReportThroughContract(cfg, {}) : {};
    }
    const parsed = this.parseJsonReport(raw);
    if (!declared) {
      throw new OutputContractError({
        nodeKey: this.nodeKey,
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
        nodeKey: this.nodeKey,
        issues: ["the verify command's $DEVFLOW_OUTPUT did not contain valid JSON"],
      });
    }
  }
}
