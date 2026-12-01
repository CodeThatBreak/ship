import "server-only";

import { z } from "zod";
import type { NodeRow } from "../../../../db/rows";
import type { AgentRunResult } from "../../../ports/agentPort";
import type { RecoveryResult } from "../../shared/types/recovery";
import type { AgentRunner } from "../../../harness/harnessExports";
import { AGENT_OUTPUT_FORMAT } from "../../../constants/declarative";
import type { FlowContextHelper, NodeSupport } from "../../shared/nodeSharedExports";
import {
  type FlowCtx,
  type NodeCapabilities,
  type RunOutcome,
  type RunOutcomeFacts,
} from "../../shared/nodeSharedExports";
import { DeclarativeAgentNode } from "../../shared/declarativeNode";
import { AgentOutputPipeline } from "../../shared/agentOutput/agentOutputPipeline";
import { failedOutputOutcome } from "../../shared/agentOutput/failedOutputOutcome";
import { RETRYABLE_OUTPUT_ERRORS } from "../../shared/agentOutput/constants/agentOutput";
import { AgentOutputError } from "../../shared/agent/outputError/outputErrorExports";
import { retryFeedbackBody } from "../../shared/agentOutput/utils/retryFeedback";
import { AgentDefSchema, type AgentDef } from "../../schemas/declarativeSchemas";
import type { RenderedBlock } from "../../../prompts/promptLibrary/types/promptLibrary";
import { nodeRoles, type NodePromptPreview, type PromptPreviewParams } from "../../shared/nodeSharedExports";
import type { ChatTurnOpts } from "../../shared/nodeRoles/types/nodeRoles";
import { converseStartExtrasOf, type ConverseStartExtras } from "./converseTurn";
import { outputContractOf } from "./outputContract";
import { resolveStartingRef } from "./baseRefResolver";
import { retryBudgetOf } from "./retryBudget";
import { AGENT_CONFIG_FIELDS } from "./constants/agentConstantsExports";
import { AGENT_START_LABEL } from "./constants/startLabel";
import { AGENT_TOOL_DESCRIPTORS } from "../../../agentTools/constants/agentTools";
import type { AgentToolName, ToolDescriptor } from "../../../agentTools/types/tools";
import { AgentRunInput, agentOutputContract } from "./schema";
import { FACT_KIND } from "../../../facts/types/facts";
import {
  agentContractDirective,
  composeAgentPrompt,
  renderAgentFeedback,
  renderAgentPrompt,
} from "./agentPrompt";
import { agentFactIntents } from "./agentFactIntents";
import { shapeAgentOutcome } from "./agentOutcome";
import { prepareAgentStart } from "./agentStartContext";
import { resolveSecretContext } from "./secretRefs";
import { agentFactOptions } from "./agentFactOptions";

/**
 * The runtime class behind every `node_templates` row with kind='agent'
 * (§4.2): one instance per (row, instance key). The prompt node declares
 * inputs/outputs statically (they show in the configurator), renders
 * PromptLibrary-style variables, and reuses the standard agent run lifecycle —
 * status, streaming, cost, artifacts, output validation. No new infrastructure.
 *
 * This is the kind's thin orchestrator (§3.11): it wires the lifecycle
 * (run / chat / recover / previewPrompt) onto the shared `AgentRunNode` tier
 * and delegates prompt assembly to `agentPrompt.ts` (the ONE prompt path
 * run/chat/preview share, so the preview cannot drift).
 * Invariants upheld: every agent response is published only through the
 * output contract (`applyOutput` — never an unvalidated pass-through), and
 * every prompt surface rides the same contract directives (composeAgentPrompt).
 * The contract is RUN-SCOPED: compiled from the EFFECTIVE merged run config
 * (see `agentOutputContract`) — one compiled contract per run, every layer:
 * prompt, validation, retry, persistence, terminal check.
 * Must never start an agent outside `execute()`'s lifecycle, never persist
 * node/artifact rows outside `applyOutcome`, and never publish a json output
 * that skipped schema validation.
 */
export class AgentTemplateNode extends DeclarativeAgentNode<AgentDef, Record<string, unknown>, Record<string, unknown>> {
  readonly promptKeys = [] as const;
  readonly order = 1000;
  override readonly retryable = true;

  /** Chat is the node's entry point: the first turn (before any output) runs the
   * rendered prompt body; later turns refine. The prompt-node key is the
   * per-instance key so the composer preview targets this node's own config. */
  override readonly capabilities: NodeCapabilities;

  readonly inputSchema: z.ZodType<Record<string, unknown>>;
  readonly outputSchema: z.ZodType<Record<string, unknown>>;

  /** the ONE agent-output path for this kind's json responses (step 05) */
  private readonly outputPipeline: AgentOutputPipeline;

  /** no declared input contract — the input is the previous node's output */
  override readonly inheritsParentInput = true;

  /** the parsed declarative definition (= the class-layer config) */
  declare readonly def: AgentDef;

  constructor(
    tmpl: {
      id: string;
      name: string;
      description: string | null;
      config: unknown;
    },
    instanceKey?: string,
    services: {
      support?: NodeSupport;
      runner?: AgentRunner;
      ctxHelper?: FlowContextHelper;
    } = {}
  ) {
    const def = AgentDefSchema.parse(tmpl.config ?? {});
    super(tmpl, instanceKey, def, "agent", services);
    this.capabilities = { refinable: true, promptNode: this.key, startLabel: AGENT_START_LABEL };
    this.inputSchema = AgentRunInput;
    this.outputPipeline = new AgentOutputPipeline(this.support);
    // the DEF-level (catalog) contract — a def-addressed fallback only; runs
    // compile their own from the effective merged config (agentOutputContract)
    this.outputSchema = agentOutputContract(this.def, this.label);
  }

  /**
   * The addressable output fields for the configurator's Contract tab: a
   * json-output agent publishes its declared output schema; markdown is the
   * default artifact contract.
   */
  override outputContract(def: Record<string, unknown> = this.def): unknown {
    return outputContractOf(def as Pick<AgentDef, "output" | "output_schema">);
  }

  /**
   * The full authoring form (see `./constants/index.ts`): one entry per knob,
   * assembled in the drawer's order — the prompt is edited in place, after
   * the node is connected, so the upstream run-context variables are
   * clickable chips.
   */
  override readonly configFields = AGENT_CONFIG_FIELDS;

  /**
   * Task 13 (Invariant 10): the declarative agent kind's kind-level allowlist
   * is the FULL built-in tool vocabulary (the descriptors record — the same
   * source every allowlist renders from); the per-node `agent_tools` config
   * is the policy that narrows it. Overriding here (not on the shared
   * declarative tier) keeps decision nodes' tier default untouched. The
   * AgentToolService enforces the same narrowing (`agentTools()` ∩ declared),
   * so the prompt's tools block and the enforced capability cannot drift.
   */
  override agentTools(): ToolDescriptor[] {
    const declared = new Set(this.def.agent_tools);
    return Object.values(AGENT_TOOL_DESCRIPTORS).filter((tool) => declared.has(tool.name));
  }

  /** The declared set the AgentToolService intersects the kind's allowlist
   *  with (the authorize seam — task 13, Invariant 10). */
  override declaredAgentTools(): readonly AgentToolName[] {
    return this.def.agent_tools;
  }

  /** An ask starts like a run (the node's model + ambient MCP layers) but never
   *  the tool allowlist or capability token — it answers prose, takes no
   *  actions. See `converseTurn.ts`. */
  protected override converseStartExtras(
    ctx: FlowCtx,
    opts: ChatTurnOpts,
    config: Record<string, unknown>,
  ): Promise<ConverseStartExtras> {
    return converseStartExtrasOf(this.runConfig(config), ctx, opts);
  }

  /**
   * Live prompt preview (step 05): the composed prompt a fresh run would
   * send, built through the SAME `getPrompt`/`composePrompt` path `run()`
   * uses so the preview is byte-identical to the run bytes — the config
   * prompt rendered against the flow vars, plus the contract directive as
   * the display block. The recorded run input is not
   * consulted here (the modal's last-run overlay shows that separately).
   * Returns null when no prompt is configured — nothing would be sent.
   */
  async previewPrompt(ctx: FlowCtx, node: NodeRow | null, params: PromptPreviewParams): Promise<NodePromptPreview | null> {
    void params;
    const config = await nodeRoles.previewConfig(this, node);
    const cfg = this.runConfig(config);
    if (!(typeof cfg.prompt === "string" && cfg.prompt.trim())) return null;
    // the preview rides the same effective-config contract compile `run()`
    // uses, so the preview bytes cannot drift from the run
    const contract = agentOutputContract(cfg, this.label);
    const { body } = await renderAgentPrompt(ctx, {}, cfg, this.label);
    const blocks: RenderedBlock[] = [];
    if (cfg.output === AGENT_OUTPUT_FORMAT.JSON) {
      // the same directive bytes composeAgentPrompt appends at run time
      blocks.push({
        kind: "contract",
        text: agentContractDirective(cfg, contract),
      });
    }
    return {
      templateKey: this.declarativeKind,
      configBody: cfg.prompt,
      assembly: { body, blocks, final: composeAgentPrompt(body, cfg, contract) },
    };
  }

  /**
   * Run the agent: render the prompt against flow variables, execute through
   * the shared run lifecycle, then validate/shape the output contract.
   *
   * Contract:
   * - **Prompt resolution** — the run input's `prompt` (chat-modal re-run)
   *   wins over the template config's `prompt`; at least one must be present.
   * - **Input inheritance** — the node declares no input contract, so
   *   `rawInput` is the previous node's output. It is exposed to the template
   *   as `{{input.<field>}}`, minus the engine-owned `prompt`/`model` keys.
   * - **Model resolution** — input `model` overrides config, and either may
   *   be a `{{...}}` ref, rendered against the flow context at run time.
   * - **Output contract** — `output: json` rides the standard contract
   *   directive and is schema-validated in `applyOutput`; the contract is
   *   RUN-SCOPED, compiled from this effective merged config (never the
   *   catalog def), so an instance-level `output`/`output_schema` override
   *   governs the prompt directive, validation, retry feedback AND the
   *   persistence/terminal checks — one contract, every layer. A missing or
   *   schema-violating response gets ONE bounded feedback retry on the same
   *   agent session before the node fails loudly. `output: markdown`
   *   publishes `{{nodes.<key>.output.markdown}}` and saves the text as an
   *   artifact. Approval-triggered instances hold at `awaiting_approval`
   *   instead of `done`.
   * - **Recorded input** — the run record persists the RENDERED final prompt
   *   plus its `prompt_source` (modal | config | default), not the raw template.
   *   Interpolated secret values are redacted back to their `{{secrets.NAME}}`
   *   refs first (task 15) — the record shows what the agent saw, never the
   *   values; the values ride the `AgentStartSpec.env` channel only.
   *
   * @param ctx - Flow execution context (task, flow, mr_branch, run services).
   * @param rawInput - The inherited run input; may carry a `prompt` override
   *   and a `model` override (plain string or `{{...}}` ref).
   * @param config - The engine-merged node config, parsed as an `AgentDef`;
   *   falls back to the constructor-parsed `this.def` if it does not parse.
   * @returns The lifecycle outcome from `execute`: `done` or
   *   `awaiting_approval`, with the contract-shaped output, artifact and reply.
   *   Exhaustion (Task 20) returns the failed outcome with the artifact instead.
   * @throws If neither input nor config supplies a non-empty prompt, or when
   *   the agent self-reports the error envelope (never retried).
   */
  async run(ctx: FlowCtx, rawInput: Record<string, unknown>, config: Record<string, unknown>): Promise<RunOutcome> {
    const cfg = this.runConfig(config);
    // the RUN-scoped contract, compiled from the EFFECTIVE merged config —
    // an instance-level `output`/`output_schema` override re-contracts the
    // run end to end (never the constructor's catalog schema)
    const contract = agentOutputContract(cfg, this.label);
    const { model, secrets, prompt, startingRef, baseSha, input } = await prepareAgentStart(
      ctx,
      rawInput,
      cfg,
      this.label,
      contract,
      this.ctxHelper,
    );

    return this.execute(ctx, {
      input,
      prompt: prompt,
      agent: {
        mode: cfg.mode,
        name: `${this.label} ${ctx.task.key}`,
        model,
        startingRef,
        settingSources: cfg.mcp_sources,
        env: secrets.env,
      },
      label: this.label.toLowerCase(),
      // persistence + the authority's terminal check ride the same contract
      outputSchema: contract,
      finalize: async result => this.finalizeOutput(ctx, result, cfg, contract, model, baseSha, secrets.env),
    });
  }

  /** Chat refinement: a follow-up run on the node's agent. The rendered
   * feedback rides the same contract directives a fresh run's prompt does —
   * the follow-up output goes through the same applyOutput validation. The
   * declared secrets resolve the same way a fresh run's do (task 15): the
   * env channel carries the values, the feedback's {{secrets.NAME}} refs
   * stay scoped to the declared set, and the recorded feedback is the raw
   * chat text (never a rendered value). */
  override async chat(ctx: FlowCtx, content: string, model?: string): Promise<string> {
    if (this.isFirstTurn(await this.node(ctx))) {
      const outcome = await this.run(
        ctx,
        { prompt: content, model: model ?? null },
        await this.nodeConfig(ctx),
      );
      return outcome.reply;
    }
    const cfg = this.runConfig(await this.nodeConfig(ctx));
    const node = await this.node(ctx);
    // the follow-up rides the same effective-config contract compile as a run
    const contract = agentOutputContract(cfg, this.label);

    const secrets = await resolveSecretContext(cfg.secret_refs, this.label);
    const prompt = composeAgentPrompt(
      await renderAgentFeedback(ctx, content, { resolveSecret: secrets.resolver }),
      cfg,
      contract,
    );

    const priorInput =
      node.input != null && typeof node.input === "object" && !Array.isArray(node.input)
        ? (node.input as Record<string, unknown>)
        : {};

    const startingRef = await resolveStartingRef(ctx, cfg);
    const baseSha = cfg.produces.includes(FACT_KIND.DIFF)
      ? await this.ctxHelper.baseShaOf(ctx, startingRef)
      : null;

    return this.execute(ctx, {
      input: { ...priorInput, model: model ?? null, feedback: content },
      prompt,
      agent: {
        mode: cfg.mode,
        name: `${this.label} ${ctx.task.key}`,
        model: model ?? cfg.model ?? null,
        startingRef,
        followUpOn: await this.support.lastAgentId(node.id),
        settingSources: cfg.mcp_sources,
        env: secrets.env,
      },
      label: `${this.label.toLowerCase()} follow-up`,
      outputSchema: contract,
      finalize: async result => this.finalizeOutput(ctx, result, cfg, contract, model ?? cfg.model ?? null, baseSha, secrets.env),
    }).then(o => o.reply);
  }

  /** Restart recovery: re-apply the same output contract through the shared
   * persistence path (applyOutcome) — a recovered finish persists the same
   * node/artifact rows as a normal finish, with the note on the event. The
   * contract is the RUN-scoped one (the node's effective merged config — what
   * the agent was asked for, never the catalog def). A contract-violating
   * recorded result is `manual` with the violation as the reason (never a
   * throw — the fixed recovery ABI). */
  async recover(ctx: FlowCtx, node: NodeRow, result: AgentRunResult, note: string): Promise<RecoveryResult> {
    if (result.status !== 'finished') {
      return { kind: 'manual', reason: `the agent run ended with ${result.status}` };
    }
    try {
      const cfg = this.runConfig(await this.nodeConfig(ctx));
      const contract = agentOutputContract(cfg, this.label);
      const outcome = await this.applyOutput(ctx, result.result ?? '', cfg, contract);
      await this.applyOutcome(ctx, outcome, { note, outputSchema: contract });
      return { kind: 'recovered' };
    } catch (e: unknown) {
      return { kind: 'manual', reason: `re-applying the recorded output failed: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  // ── internals ─────────────────────────────────────────────────────────────

  /**
   * The output-contract path both run() and chat() finalize through: markdown
   * output is validated directly (an empty response is a typed failure —
   * never a fabricated empty-response placeholder); json output rides the ONE
   * agent-output pipeline (step 05) — the contract with its bounded feedback
   * retry (`retryBudget`), typed events on every outcome; exhaustion returns
   * the failed terminal with the `failed_output` artifact (Task 20, F2). The
   * doc comment on `applyOutput` covers the shared contract.
   */
  private async finalizeOutput(
    ctx: FlowCtx,
    result: AgentRunResult,
    cfg: AgentDef,
    contract: z.ZodType<Record<string, unknown>>,
    model: string | null,
    baseSha: string | null,
    env: Record<string, string> = {}
  ): Promise<RunOutcome> {
    // Task 07 (A1/F4): the run's self-reported git facts become facts when the
    // def declares `produces`. The diff capture is git I/O, so it runs HERE —
    // before the terminal write's batch (the stepRollup precedent: git never
    // joins a transaction); the intents persist inside applyOutcome's tx.
    // Task 08: the capture pins the run-start `baseSha`, so the diff fact
    // carries the agent-vs-branch attribution.
    const facts = await agentFactIntents(result, cfg, (branch) => this.makeDiff(ctx, branch, { baseSha }), agentFactOptions(ctx, this.ctxHelper, baseSha));
    if (cfg.output !== AGENT_OUTPUT_FORMAT.JSON) {
      return this.applyOutput(ctx, result.result ?? '', cfg, contract, facts ?? undefined);
    }
    const node = await this.node(ctx);
    const budget = retryBudgetOf(cfg, this.retryBudget);
    try {
      return await this.outputPipeline.run<RunOutcome>({
        ctx,
        nodeId: node.id,
        label: this.label,
        text: result.result ?? '',
        budget,
        validate: (t) => this.applyOutput(ctx, t, cfg, contract, facts ?? undefined),
        // the retry prompt re-states the full RUN-scoped contract — the same
        // compiled bytes the first prompt's directive carried
        retryPrompt: (failure) => composeAgentPrompt(retryFeedbackBody(failure), cfg, contract),
        executeRetry: async (prompt) => {
          const { result: retry } = await this.runner.executeRun(
            ctx,
            node.id,
            async () =>
              this.runner.startAgent(ctx, {
                prompt,
                mode: cfg.mode,
                name: `${this.label} ${ctx.task.key}`,
                model,
                // E2 fix: the feedback retry starts from the SAME ref the first
                // run did — the one resolver, not a dropped knob
                startingRef: await resolveStartingRef(ctx, cfg),
                followUpOn: await this.support.lastAgentId(node.id),
                settingSources: cfg.mcp_sources,
                // task 15: the retry keeps the same declared-secret env channel
                env,
              }),
            `${this.label.toLowerCase()} retry`
          );
          return retry.result ?? '';
        },
      });
    } catch (e: unknown) {
      // Task 20 (use case 8e): a retryable miss escapes the pipeline only via its
      // exhaustion branch — the failed terminal carries the artifact (F2).
      if (e instanceof AgentOutputError && RETRYABLE_OUTPUT_ERRORS.has(e.code)) {
        return failedOutputOutcome(this.label, e, budget);
      }
      throw e;
    }
  }

  /**
   * The output-contract path both run() and chat() finalize through (and
   * `recover` re-applies): the shaping itself lives in `agentOutcome.ts` —
   * markdown output is validated directly (an empty response is a typed
   * failure — never a fabricated empty-response placeholder); json output
   * rides the ONE agent-output pipeline (step 05) via `finalizeOutput`.
   * `contract` is the caller's RUN-scoped schema (the effective merged
   * config compiled once per run). The approval hold is computed per attempt
   * from the flow graph.
   */
  private async applyOutput(
    ctx: FlowCtx,
    text: string,
    cfg: AgentDef,
    contract: z.ZodType<Record<string, unknown>>,
    facts?: RunOutcomeFacts,
  ): Promise<RunOutcome> {
    return shapeAgentOutcome(text, cfg, contract, this.label, await this.holdsForApproval(ctx), facts);
  }
}

import { declarativeKindRegistry } from "../../declarativeRegistry";
import type { NodeDefinition } from "../../shared/nodeDefinition";

declarativeKindRegistry.register("agent", AgentDefSchema, (row, inst) =>
  new AgentTemplateNode(row, inst) as NodeDefinition<unknown, Record<string, unknown>>);
