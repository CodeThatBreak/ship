import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import { agentRunner } from '../../../harness/harnessExports';
import { prompts } from '../../../prompts/promptLibrary';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { nodeSupport } from '@/lib/composition/container';
import { ARTIFACT_KIND } from '../../../constants/vocabulary';
import { hasRunUsage, runUsagePayload } from '../../../usage/runUsagePayload';
import { validateStandardAgentOutput } from '../../shared/agentOutput/utils/standardOutput';
import { VerifyAgentVerdictSchema, type VerifyAgentVerdict } from './schema';
import { VERIFY_AGENT_PROMPT_KEY } from './constants/verifyVocabulary';

/**
 * VerifyAgentRunner — the verify node's agent-mode verification runs (the
 * VerifyFixRunner analog): assemble the verification prompt, execute one
 * agent run against the live sandbox, and validate the response into the
 * verdict contract. The node's loop owns WHEN to verify and WHAT the verdict
 * means for the chain; this class owns HOW one verification run happens.
 *
 * Contract:
 *  - the response is validated with the standard agent-output validation —
 *    `no_json`, the agent's error envelope, and schema violations are the
 *    standard typed errors, never silent verdicts
 *  - an AgentReplySignal propagates: a verifier that asks a question instead
 *    of judging has not verified (the node fails the run with its message)
 *  - RunSupersededError propagates (asymmetric with VerifyFixRunner, which
 *    swallows it): a superseded verification must end the loop quietly, not
 *    feed it another cycle — the node's existing catch ends the loop and the
 *    superseding claim owns the terminal
 *  - the usage artifact persists here (a single-row write — no transaction;
 *    the fix runner's $transaction exists because FIX + USAGE is a multi-row
 *    write); the report artifact belongs to the node's applyOutcome path
 *
 * Must never: loop, validate the `report` field against the declared
 * `output_schema` (the node owns that contract), or publish anything.
 */
export class VerifyAgentRunner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly runner: AgentRunner = agentRunner,
    private readonly ctxHelper: FlowContextHelper = flowCtxHelper
  ) {}

  /** Run one verification agent against the live sandbox; returns the validated verdict. */
  async verify(args: {
    ctx: FlowCtx;
    node: NodeRow;
    branch: string | null;
    baseUrl: string | null;
    model: string | null;
    promptBody: string | null;
    label: string;
  }): Promise<{ verdict: VerifyAgentVerdict }> {
    const { ctx, node, branch, baseUrl, model, promptBody, label } = args;
    const vars = {
      ...this.ctxHelper.taskPromptVars(ctx),
      'run.branch': branch ?? '',
      'sb.baseUrl': baseUrl ?? '',
    };
    // byte-parity rule (I7): internal-block whitespace is normalized inside
    // PromptLibrary — no per-node collapse, preview and run stay identical
    const prompt = promptBody?.trim()
      ? prompts.assemblePrompt(VERIFY_AGENT_PROMPT_KEY, vars, { body: promptBody }).final
      : prompts.resolve(VERIFY_AGENT_PROMPT_KEY, vars);

    // a superseded verification propagates (RunSupersededError) — the node's
    // catch ends the loop quietly and the superseding claim owns the terminal
    const run = await this.runner.executeRun(
      ctx,
      node.id,
      () =>
        this.runner.startAgent(ctx, {
          prompt,
          mode: 'agent',
          name: `${label} verification ${ctx.task.key}`,
          model,
          startingRef: branch ?? undefined,
        }),
      `${label} verification`
    );

    if (hasRunUsage(run.usage)) {
      // one row — no transaction (the fix runner's tx wraps FIX + USAGE, a
      // multi-row write; the single-write case goes straight through)
      await this.support.saveArtifact(
        node.id,
        ctx.flow.id,
        ARTIFACT_KIND.USAGE,
        JSON.stringify(runUsagePayload(run.usage))
      );
    }

    const verdict = validateStandardAgentOutput({
      label: `${label} verification`,
      text: run.result.result ?? '',
      schema: VerifyAgentVerdictSchema,
      mustBeObject: true,
      noJsonNote: 'the verification agent must return the verdict JSON (the output contract)',
      mismatchNote: `${label}: the verification agent's verdict violated its contract`,
    });
    return { verdict };
  }
}
