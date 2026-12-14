import 'server-only';

import type { z } from 'zod';
import { config } from '../../../config';
import type { AgentRunResult } from '../../ports/agentPort';
import { agentRunner, type AgentRunner, type AgentStartInput } from '../../harness/harnessExports';
import { flowCtxHelper } from './runContext';
import type { FlowContextHelper } from './runContext/flowContextHelper';
import type { FlowCtx } from './runContext/types/flowContext';
import type { NodeSupport } from './nodeSupport';
import { nodeSupport, engineParts } from '@/lib/composition/container';
import { NodeDefinition } from './nodeDefinition';
import type { RunOutcome } from './types/runOutcome';
import type { ChatTurnOpts } from './nodeRoles/types/nodeRoles';
import type { RunCostSummary } from '../../harness/types/runCostSummary';
import { AGENT_TOKEN_ENV, AGENT_TOOL_SETS } from '../../agentTools/constants/agentTools';
import type { ToolDescriptor } from '../../agentTools/types/tools';
import { agentToolsBlock, redactCapabilityToken } from '../../agentTools/utils/toolsPromptBlock';
import { appendRunBlock } from './promptBlocks';
import { TOOL_POLICY_INPUT_KEY } from '../../constants/agentRunPolicy';
import { effectiveAgentTools, recordedRunToolPolicy } from './runToolPolicy';
import { hasRunUsage, runUsagePayload } from '../../usage/runUsagePayload';
import { hasTranscript } from '../../transcript/transcriptPayload';
import type { NodeRunStatus } from '../../../../constants/flow';
import { FLOW_STATUS, NODE_RUN_STATUS } from '../../../../constants/flow';
import type { NodeRow } from '../../../db/rows';
import { RunSupersededError } from '../../errors/runSupersededError';
import { AGENT_OUTPUT_ERROR, AgentOutputError } from './agent/outputError/outputErrorExports';
import { AgentReplySignal } from './agent/replyEnvelope/replyEnvelopeExports';
import { inputWaitEvent } from './utils/applyInputWait';
import { toStatusOf } from '../../runtime/transitions/utils/transitionLookup';

/**
 * The middle tier of the node family (§T4b): a run here goes through the
 * agent runner. The membership test is behavioral, not a name list — "does
 * run() (or its handlers) ever start an agent?" — which picks plan, build,
 * pipeline, review and resolve in, keeps start / http / script out, and lets
 * future kinds classify themselves by extending this tier.
 *
 * It owns the pieces of the agent lifecycle every member genuinely shares,
 * moved down from the root class one level:
 *
 *  - `execute()` — the run lifecycle (running status, recorded input blob,
 *    runner execution, outcome application through the one persistence path),
 *  - `converse()` — the lightweight "just chat" follow-up (no node state
 *    changes),
 *  - the default `chat()` — the rerun-with-feedback recipe plan/build share:
 *    a chat message re-asks this node's run with the message mapped into its
 *    feedback field (`chatInput()`; defs whose contract names the guidance
 *    field differently — review/resolve `instructions` — override it, and the
 *    bespoke orchestration (pipeline's gate rerun, agent kinds' follow-up
 *    render) overrides `chat()` whole).
 */
export abstract class AgentRunNode<
  I = unknown,
  O extends Record<string, unknown> = Record<string, unknown>,
> extends NodeDefinition<I, O> {
  /** The agent runner — constructor-injected, the singleton is the default. */
  protected readonly runner: AgentRunner;

  /** Step 08 (Invariant 10) — the agent-run tier's default toolset: every
   *  kind that runs an agent gets live flow state + the bounded
   *  self-failure; build/step-build override with the checklist-claim tool.
   *  Non-agent kinds (start/http/script) keep the base `[]` default. */
  override agentTools(): ToolDescriptor[] {
    return [...AGENT_TOOL_SETS.readAndReport];
  }

  constructor(
    support: NodeSupport = nodeSupport,
    runner: AgentRunner = agentRunner,
    ctxHelper: FlowContextHelper = flowCtxHelper
  ) {
    super(support, ctxHelper);
    this.runner = runner;
  }

  /**
   * The run input a chat message maps into: `{ feedback, model }` by default
   * — the field plan/build consume. Overrides re-map the message onto the
   * node's own guidance field without duplicating the recipe.
   */
  protected chatInput(content: string, model?: string): Record<string, unknown> {
    return { feedback: content, model: model ?? null };
  }

  /**
   * Chat follow-up on this node's agent: re-run it with the message as
   * feedback. `model` is the per-run override the developer picked in the
   * chat panel.
   *
   * The turn is also where a REFINE the agent could not satisfy is handed back
   * to the developer instead of killing the node. `sendChat` claims the node
   * through `chatRefine` before dispatching, so a throw escaping this method
   * reaches `BgRunner` and fails the node via `stageError` — which stalls the
   * flow (downstream edges never advance) and shows an ERROR where the
   * developer asked a question.
   *
   * The one case that is deliberately not an error is `agent_reported`: the
   * agent answered with the standard error envelope rather than fabricating
   * output — "I need the aria-label vs tooltipContent explanation, but the
   * schema only allows branch and branchName". Its reason IS the turn's reply
   * (the pipeline already emitted the typed `agent_reported` event, and it is
   * never retried: the agent said it cannot comply), and the claim is reverted
   * to the pre-claim status so the node is exactly as conversable as before.
   *
   * The reply signal is the sibling case: the agent answered the developer's
   * question through the bidirectional reply envelope instead of re-producing
   * output (D10 — a refine message may be a QUESTION about the agent's work).
   * A question never holds anything in a turn: the claim simply landed no
   * outcome, so the handling is identical — revert to the pre-claim status,
   * return the agent's message as the turn's reply.
   *
   * This branch is only reachable because the turn marks its ctx before
   * dispatching: `execute()`'s reply catch rethrows the signal for a REFINE
   * turn (R7 — a claim on a node with published output, or a failed node WITH
   * output, reverts here), while a prompt-as-body FIRST turn (R10 — the
   * answer must ride as feedback NEXT TO the recorded prompt, never replace
   * it) and the auto run hold instead. The marker is per-turn: `sendChat`
   * builds a fresh ctx per turn, so it can never leak across turns.
   *
   * Every other throw still fails the node — a genuine harness or contract
   * error must stay loud.
   */
  async turn(ctx: FlowCtx, content: string, opts?: ChatTurnOpts): Promise<string> {
    // the R7/R10 split marker (§3.4): this turn is a CHAT claim, not an auto
    // run — `execute()`'s reply catch reads it to rethrow refine-turn signals
    // to this branch. Per-turn ctx: the marker dies with the turn.
    ctx.turnClaim = { previousStatus: opts?.previousStatus ?? null };
    try {
      return await this.chat(ctx, content, opts?.model);
    } catch (e: unknown) {
      if (e instanceof AgentReplySignal) {
        // same contract as agent_reported: the reply is the turn's answer, the
        // claim reverts so the node stays exactly as conversable as before
        if (opts?.previousStatus == null) throw e;
        await this.revertUnlandedTurn(ctx, opts.previousStatus);
        return e.reply.message;
      }
      if (!(e instanceof AgentOutputError) || e.code !== AGENT_OUTPUT_ERROR.AGENT_REPORTED) throw e;
      // without the pre-claim status there is no target to hand the claim back
      // to (the retry-replay path calls turn() without one) — the turn cannot
      // answer, and the original failure must stay the one reported
      if (opts?.previousStatus == null) throw e;
      await this.revertUnlandedTurn(ctx, opts.previousStatus);
      return e.detail.reported?.reason ?? e.detail.message;
    }
  }

  /**
   * Hand a claimed chat turn's node back to its pre-claim status — the
   * `chatRevert` path `PlanNode` already used for its no-apply turns. Fenced
   * by the attempt token when the run holds one, so a superseded turn can
   * never revert a newer attempt's claim; the from-set fence decides when the
   * claim already released the node (a superseded turn's token is gone).
   */
  protected async revertUnlandedTurn(ctx: FlowCtx, previousStatus: string): Promise<void> {
    const node = await this.node(ctx);
    const attemptId = node.attemptId;
    if (attemptId) {
      await this.support.applyTransitionFenced({
        flowId: ctx.flow.id,
        nodeKey: this.key,
        nodeId: node.id,
        attemptId,
        key: 'chatRevert',
        toStatus: toStatusOf('chatRevert', previousStatus),
      });
      return;
    }
    await this.support.applyTransition(ctx.flow.id, this.key, 'chatRevert', {
      toStatus: toStatusOf('chatRevert', previousStatus),
    });
  }

  /**
   * Decline a claimed chat turn without running: hand the claim back to its
   * pre-claim status through the declared `chatRevert` transition (the
   * hint paths in build/resolve/review/pipeline `chat()` overrides). A
   * direct `chat()` call carries no claim (`turn()` never marked the ctx),
   * so this is a no-op there — the node was never flipped to `running`.
   */
  protected async revertClaimedTurn(ctx: FlowCtx): Promise<void> {
    const previousStatus = ctx.turnClaim?.previousStatus;
    if (previousStatus == null) return;
    await this.revertUnlandedTurn(ctx, previousStatus);
  }

  /**
   * A chat turn before the node's first run carries the prompt body, not
   * feedback: the composer's first message IS the node's prompt (the same
   * shape the retired prompt modal recorded — plan's precedent). Once the
   * node has published an output, turns are refine feedback on that output.
   * A failed node with no output is still a first turn (the retry is a
   * fresh run).
   *
   * `claimedStatus` is the PRE-CLAIM status a turn carried in its marker
   * (agent-converse-input-wait §3.4/R10): the `chatRefine` claim flips the
   * row to `running` before the turn's run starts, so the live status can
   * never read pending/failed — a turn-claimed run must test the pre-claim
   * status to recognize its first turn. Kind `chat()` overrides pass
   * `ctx.turnClaim?.previousStatus`; omitted (a direct `chat()` call with no
   * claim marker), the live row decides as before.
   */
  protected isFirstTurn(node: NodeRow, claimedStatus?: string | null): boolean {
    const status = claimedStatus === undefined ? node.status : claimedStatus;
    return node.output == null && (status === FLOW_STATUS.PENDING || status === FLOW_STATUS.FAILED);
  }

  async chat(ctx: FlowCtx, content: string, model?: string): Promise<string> {
    const outcome = await this.run(
      ctx,
      this.inputSchema.parse(this.chatInput(content, model)) as I,
      await this.nodeConfig(ctx)
    );
    return outcome.reply;
  }

  /**
   * Lightweight conversational follow-up ("just chat" mode): a question to the
   * node's existing agent that must NOT change node status, artifacts, or
   * checklists — it only answers. Never starts a node run: without an agent
   * there is nothing to converse with.
   */
  async converse(ctx: FlowCtx, content: string): Promise<string> {
    const node = await this.node(ctx);
    const agentId = await this.support.lastAgentId(node.id);
    if (!agentId) {
      return `There's no ${this.label} agent to chat with yet. Run the step first (or switch on refine mode), then ask me anything.`;
    }
    const prompt =
      `${content}\n\n` +
      `Respond conversationally and concisely. This is a question about your work, ` +
      `not a request to redo it: do not produce a new plan, diff, or plan-meta block, ` +
      `and do not modify any files.`;
    const run = await this.runner.executeRun(
      ctx,
      node.id,
      () =>
        this.runner.startAgent(ctx, {
          prompt,
          mode: 'plan',
          name: `${this.label} chat ${ctx.task.key}`,
          followUpOn: agentId,
        }),
      `${this.label} chat`,
      { ownsNodeStatus: false }
    );
    return run.result.result ?? 'Done.';
  }

  /**
   * Full run lifecycle: mark running, persist the input blob (whose recorded
   * `prompt` field is the exact final prompt, and whose `tool_policy` field
   * records the effective tool/MCP policy the run ran under — task 16, C2),
   * execute through the runner, then apply the outcome (artifact, output,
   * status, event). Returns the outcome so run() can hand it back to the
   * orchestrator.
   *
   * `opts.outputSchema` is the run-scoped output contract a config-overridden
   * declarative kind compiled from its effective merged config: forwarded to
   * `applyOutcome` so the persistence parse and the authority's terminal
   * check validate the SAME contract the prompt directive and shaping did.
   *
   * Reply-envelope semantics (agent-converse-input-wait §3.3, locked decision
   * D5): when the run's outcome application throws the reply signal, a
   * REFINABLE kind holds durably — the `waiting` outcome rides the SAME
   * side-channel wrapping the terminal tail uses (usage/transcript) and lands
   * through `applyOutcome`'s hold batch (the `input_request` artifact, the
   * attempt-fenced `agentInputWait` transition, the assistant chat message,
   * the lifecycle event — ONE transaction; no `addNodeMessage` here, the hold
   * batch owns the message). The pipeline already emitted `agent_replied` and
   * never retried. A non-refinable kind (case R6 — e.g. decision, a kind
   * chat cannot resume) keeps the chat+failure mapping: the question lands in
   * the node's chat and the signal re-throws mapped to the standard
   * `agent_reported` failure.
   *
   * A turn-claimed run (the `turnClaim` marker `turn()` leaves on the
   * per-turn ctx) splits further (§3.4): a REFINE turn's reply signal is
   * rethrown so `turn()`'s branch reverts the claim and answers with the
   * message (R7 — a question never holds anything in a turn), while a
   * prompt-as-body FIRST turn holds — the recorded prompt must survive next
   * to the answer (R10). The first-turn test reads the pre-claim status off
   * the marker: the `chatRefine` claim flipped the row to `running` before
   * this run started, so the live row cannot tell a first turn from a refine.
   */
  protected async execute(
    ctx: FlowCtx,
    opts: {
      input: Record<string, unknown>;
      prompt: string;
      agent: Omit<AgentStartInput, 'prompt'>;
      label: string;
      outputSchema?: z.ZodType<O>;
      finalize: (result: AgentRunResult) => Promise<RunOutcome>;
    }
  ): Promise<RunOutcome> {
    const node = await this.node(ctx);
    const attemptId = node.attemptId;
    // Step 08 (Invariant 10): the running agent's tools ride the prompt as a
    // locked appended block — only when the endpoint is reachable
    // (SERVER_PUBLIC_URL) and the kind declares tools. The token never enters
    // prompt text: every runtime receives it through the run environment
    // (cloud `cloud.envVars`; the agent host child's env for local runs) and
    // the block references the env var. The recorded input blob always
    // redacts the token (it is what the UI/retry record shows).
    const execMode = this.ctxHelper.execMode(ctx);
    const apiToken = attemptId != null ? (engineParts.attemptRegistry.apiTokenOf(node.id) ?? null) : null;
    // §3.4 (single assembly — no post-assembly mutation): the tools block
    // rides the SAME append+normalization seam the kind previews use, so the
    // agent preview and the run prompt cannot drift.
    const toolsBlock = this.agentToolsBlockOf(ctx, node.nodeKey, apiToken);
    const prompt = appendRunBlock(opts.prompt, toolsBlock);
    // Task 16 (C2): the effective tool/MCP policy is RECORDED, not silent —
    // the `env` channel's sibling rides the recorded-input blob next to the
    // recorded prompt, so cloud-vs-local divergence (the cloud adapter's
    // local-runtime-only `settingSources` drop) is a recorded decision.
    const toolPolicy = recordedRunToolPolicy({
      execMode,
      requested: opts.agent.settingSources,
      tools: effectiveAgentTools(this.agentTools(), this.declaredAgentTools()),
    });
    await this.support.setNode(node.id, {
      input: redactCapabilityToken(JSON.stringify({ ...opts.input, [TOOL_POLICY_INPUT_KEY]: toolPolicy }), apiToken),
    });
    const start = () =>
      this.runner.startAgent(ctx, {
        ...opts.agent,
        prompt,
        nodeId: node.id,
        // task 15: the node's declared-secret env merges under the capability
        // token — the token wins the key if a secret ever shares its name
        env: this.startEnv(opts.agent.env, apiToken),
      });
    try {
      const { result, usage, transcript } = await this.runner.executeRun(ctx, node.id, start, opts.label, {
        attemptId: attemptId ?? undefined,
      });
      // the wrap covers finalize ONLY — the outer catch keeps handling
      // RunSupersededError from the run/applyOutcome path, and this branch
      // must never swallow it (reply signal → hold or the R6 chat+failure
      // mapping, per capabilities.refinable)
      let outcome: RunOutcome;
      try {
        outcome = await opts.finalize(result);
      } catch (e: unknown) {
        if (!(e instanceof AgentReplySignal)) throw e;
        // R7 (§3.4): a REFINE turn's question never holds — rethrow so
        // turn()'s branch reverts the claim and answers with the message.
        // A prompt-as-body first turn (isFirstTurn against the PRE-CLAIM
        // status — R10: the answer must ride as feedback NEXT TO the
        // recorded prompt, never replace it) and the auto run proceed to
        // the hold/mapping below.
        if (ctx.turnClaim != null && !this.isFirstTurn(node, ctx.turnClaim.previousStatus)) throw e;
        if (this.capabilities.refinable !== true) {
          // case R6 (non-refinable — chat cannot resume the kind): the
          // agent's question is the one thing that must survive the mapped
          // failure — it lands in the node's chat before the error re-throws
          await this.support.addNodeMessage(ctx.flow.id, this.key, e.reply.message);
          throw new AgentOutputError({
            code: AGENT_OUTPUT_ERROR.AGENT_REPORTED,
            label: opts.label,
            message: `${opts.label}: ${e.reply.message}`,
            issues: [],
            reported: { reason: e.reply.message },
            response: e.response,
          });
        }
        // the durable hold (D5, §3.3): the SAME side-channel wrapping the
        // terminal tail uses — usage/transcript ride the hold batch — and
        // `applyOutcome`'s waiting branch lands it (artifact, fenced
        // transition, the assistant chat message, event — ONE transaction).
        // The pipeline already emitted `agent_replied` and never retried.
        const waiting: RunOutcome = {
          status: NODE_RUN_STATUS.WAITING,
          output: {},
          event: inputWaitEvent(opts.label),
          reply: e.reply.message,
        };
        const withUsage = this.withRunUsage(waiting, usage);
        const withTranscript: RunOutcome = hasTranscript(transcript) ? { ...withUsage, transcript } : withUsage;
        return await this.applyOutcome(ctx, withTranscript, {
          fenceSuperseded: Boolean(attemptId),
          attemptId,
          outputSchema: opts.outputSchema,
        });
      }
      // Task 21: the run's token/cost usage rides the outcome as a side-channel —
      // `applyOutcome` persists it as a `usage` artifact inside the terminal
      // batch (Invariant F2). A run that reported no usage attaches nothing.
      const withUsage = this.withRunUsage(outcome, usage);
      // Task 22 (use case 8c): the capped tool-call log rides the same
      // side-channel — persisted as a `transcript` artifact in the terminal
      // batch. A run with no tool calls attaches nothing.
      const withTranscript: RunOutcome = hasTranscript(transcript) ? { ...withUsage, transcript } : withUsage;
      return this.applyOutcome(ctx, withTranscript, {
        fenceSuperseded: Boolean(attemptId),
        attemptId,
        outputSchema: opts.outputSchema,
      });
    } catch (e) {
      if (e instanceof RunSupersededError) {
        return await this.supersededOutcome(ctx, opts.label);
      }
      throw e;
    }
  }

  /**
   * The agent tools block for this node's runs and previews — the ONE
   * resolution both paths share, so the agent preview's `final` and the run
   * prompt are byte-identical for the same inputs (prompt-mechanism §3.4):
   * the endpoint base URL and the kind's toolset come from config/`agentTools()`,
   * and `token` is null on previews (the block then describes the capability
   * token as "issued at run start" instead of referencing a live one).
   */
  protected agentToolsBlockOf(ctx: FlowCtx, nodeKey: string, token: string | null): string {
    return agentToolsBlock({
      baseUrl: config.serverPublicUrl(),
      flowId: ctx.flow.id,
      nodeKey,
      token,
      tools: this.agentTools(),
    });
  }

  private async supersededOutcome(ctx: FlowCtx, label: string): Promise<RunOutcome> {
    const current = await this.node(ctx);
    const output = current.output && typeof current.output === 'object' ? current.output : {};
    return {
      status: current.status as NodeRunStatus,
      output,
      event: `${label} superseded`,
      reply: '',
    };
  }

  /**
   * Attach a finished agent run's usage to its outcome. The shared terminal
   * batch persists this as a `usage` artifact; duration-only captures attach
   * nothing. Plan turns use the same handoff because they own a bespoke
   * chat/revert lifecycle instead of calling `execute()`.
   */
  protected withRunUsage(outcome: RunOutcome, usage?: RunCostSummary): RunOutcome {
    return hasRunUsage(usage) ? { ...outcome, usage: runUsagePayload(usage) } : outcome;
  }

  /**
   * The run's env: the node's declared-secret values (task 15) merged under
   * the attempt's capability token (step 08). The values live only on the
   * start spec — they never touch the recorded input blob or any row.
   */
  private startEnv(
    secrets: Record<string, string> | undefined,
    apiToken: string | null
  ): Record<string, string> | undefined {
    const env: Record<string, string> = { ...(secrets ?? {}) };
    if (apiToken) env[AGENT_TOKEN_ENV] = apiToken;
    return Object.keys(env).length > 0 ? env : undefined;
  }
}
