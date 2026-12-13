import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/nodeSharedExports';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import { agentRunner } from '../../../harness/harnessExports';
import { RunSupersededError } from '../../../errors/runSupersededError';
import { prompts } from '../../../prompts/promptLibrary';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { nodeSupport } from '@/lib/composition/container';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ARTIFACT_KIND } from '../../../constants/vocabulary';
import { hasRunUsage, runUsagePayload } from '../../../usage/runUsagePayload';
import { VERIFY_FIX_PROMPT_KEY, VERIFY_FIX_AGENT_PROMPT_KEY } from './constants/verifyVocabulary';
import { VERIFY_MODE, type VerifyMode } from '../../../constants/declarative';

/**
 * VerifyFixRunner — the verify node's fix-agent runs (the GateFixRunner
 * analog): assemble the fix prompt from the failed verification report,
 * execute one agent run on the verify branch, and persist the fix artifact.
 * The retry loop in VerifyNode owns WHEN to fix (the bounded
 * `max_fix_attempts` budget); this class owns HOW a fix run happens.
 *
 * Must never: loop (the node's loop owns the bounded budget), or let a
 * superseded run surface as anything else — a cancelled/retried verify
 * surfaces as `RunSupersededError` and ends the fix quietly (the node's
 * loop then ends without publishing).
 */
export class VerifyFixRunner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly runner: AgentRunner = agentRunner,
    private readonly ctxHelper: FlowContextHelper = flowCtxHelper
  ) {}

  /** Run one fix agent against a failed verification: prompt, execute, persist. */
  async fix(args: {
    ctx: FlowCtx;
    node: NodeRow;
    branch: string | null;
    report: Record<string, unknown>;
    verifyCommand: string;
    baseUrl: string | null;
    attempt: number;
    maxFixAttempts: number;
    label: string;
    /** command → verify_fix ("re-run the verify command"); agent → verify_fix_agent
     *  (the loop re-runs the verification agent — the fix agent must not claim
     *  the fix verified itself) */
    verifyMode: VerifyMode;
  }): Promise<void> {
    const { ctx, node, branch, report, verifyCommand, baseUrl, attempt, maxFixAttempts, label, verifyMode } = args;
    const vars = {
      ...this.ctxHelper.taskPromptVars(ctx),
      'run.branch': branch ?? '',
      'sb.baseUrl': baseUrl ?? '',
      'sb.report': JSON.stringify(report, null, 2),
      'sb.verifyCommand': verifyCommand,
      'dev.message': '',
    };
    // the command fix template's "re-run the verify command" instruction is
    // wrong for agent mode — there the LOOP re-runs the verification agent
    const promptKey = verifyMode === VERIFY_MODE.AGENT ? VERIFY_FIX_AGENT_PROMPT_KEY : VERIFY_FIX_PROMPT_KEY;

    // byte-parity rule (I7): internal-block whitespace is normalized inside
    // PromptLibrary — no per-node collapse, preview and run stay identical
    const prompt = prompts.resolve(promptKey, vars);

    await this.support.emitLifecycle(
      ctx.flow.id,
      node.id,
      `verification failed. Fix run ${attempt}/${maxFixAttempts}`,
      { attempt },
      undefined,
      { code: EVENT_CODE.VERIFY_FIX_STARTED, attemptId: node.attemptId ?? undefined }
    );

    let run: Awaited<ReturnType<typeof this.runner.executeRun>>;
    try {
      run = await this.runner.executeRun(
        ctx,
        node.id,
        () =>
          this.runner.startAgent(ctx, {
            prompt,
            mode: 'agent',
            name: `${label} fix ${ctx.task.key}`,
            startingRef: branch ?? undefined,
          }),
        `${label} fix`
      );
    } catch (e) {
      if (e instanceof RunSupersededError) return;
      throw e;
    }

    await this.support.transaction(async tx => {
      await this.support.saveArtifact(
        node.id,
        ctx.flow.id,
        ARTIFACT_KIND.FIX,
        run.result.result ?? '',
        { attempt },
        undefined,
        tx
      );
      if (hasRunUsage(run.usage)) {
        await this.support.saveArtifact(
          node.id,
          ctx.flow.id,
          ARTIFACT_KIND.USAGE,
          JSON.stringify(runUsagePayload(run.usage)),
          undefined,
          undefined,
          tx
        );
      }
    });
  }
}
