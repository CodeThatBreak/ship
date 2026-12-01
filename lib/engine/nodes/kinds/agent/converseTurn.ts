import "server-only";

import type { FlowCtx } from "../../shared/runContext/types/flowContext";
import type { ChatTurnOpts } from "../../shared/nodeRoles/types/nodeRoles";
import type { SettingSource } from "../../../templates/schemas/mcpSources";
import { buildFlowContext } from "../../../context/flowVariables";
import { TemplateRenderer } from "../../shared/templateRenderer";
import type { AgentDef } from "../../schemas/declarativeSchemas";

/** The start-spec knobs an ask turn resolves before it starts an agent. */
export interface ConverseStartExtras {
  readonly model: string | null;
  readonly settingSources?: SettingSource[];
}

/**
 * The declarative agent kind's ask-turn resolution (the read-only `converse`
 * turn's two knobs). Split out of `agentTemplateNode.ts` both to keep the
 * class file under the size gate and because these are pure config→start-spec
 * projections, not lifecycle: given the def, what model and what ambient
 * settings does an ask run with.
 *
 * An ask publishes nothing, so there is no run contract for the config layers
 * to govern — these read the DEF (the catalog template), which is why they
 * live beside the def schema rather than on the run path.
 */

/**
 * An ask runs on the composer's model pick, else the node's configured `model`
 * (rendered against the flow context when it is a `{{...}}` ref) — the same
 * resolution a run does, so a question costs what the node's own model costs.
 * Null when the composer picked none and the def names none (the runner's
 * default applies).
 */
export const converseModelOf = async (
  def: AgentDef,
  ctx: FlowCtx,
  opts: ChatTurnOpts,
): Promise<string | null> => {
  if (opts.model) return opts.model;
  const model = def.model;
  if (!model) return null;
  return TemplateRenderer.render(model, await buildFlowContext(ctx)).trim() || null;
};

/**
 * An ask keeps the node's ambient MCP layers: a question about the work often
 * needs the same servers the run used (a Jira ticket, a dashboard). It does NOT
 * inherit the node's tool allowlist or capability token — an ask answers in
 * prose and must never take a mutating action.
 */
export const converseSettingSourcesOf = (def: AgentDef): { settingSources?: SettingSource[] } => ({
  settingSources: def.mcp_sources,
});

/** The full start-spec resolution for an ask turn: model + ambient layers. */
export const converseStartExtrasOf = async (
  def: AgentDef,
  ctx: FlowCtx,
  opts: ChatTurnOpts,
): Promise<ConverseStartExtras> => ({
  model: await converseModelOf(def, ctx, opts),
  ...converseSettingSourcesOf(def),
});
