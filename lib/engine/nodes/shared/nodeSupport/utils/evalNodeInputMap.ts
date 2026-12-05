import "server-only";

import type { FlowCtx } from "../../runContext/types/flowContext";
import { buildFlowContext } from "../../../../context/flowVariables";
import { evalInputMapOver } from "../../../../runtime/staging/utils/evalInputMap";

/**
 * The template node's `input_map` fields evaluated over the flow context —
 * the SAME evaluation the StageRunner's run path applies at run time
 * (`evalInputMapOver` over the same `buildFlowContext` the runner builds),
 * exposed to node kinds that must consult a mapped field BEFORE a run
 * exists (the build planner's `input_map.plan` fallback — the map is applied
 * after `triggerRuns` in the runner, so the trigger side can otherwise never
 * see it; build-standalone-flows.md A2/A3). Returns the evaluated mapped
 * fields only (`{}` when the template spec carries no map); a failing
 * expression throws the runtime's loud field-naming error — never swallowed.
 */
export const evalNodeInputMap = async (
  ctx: FlowCtx,
  nodeKey: string,
): Promise<Record<string, unknown>> => {
  // call-time import (the GraphNodeApprovalPolicy precedent in the
  // composition root): the template store's module init pulls the node
  // registry through the template lint, and NodeSupport sits beneath that
  // registry — a static import would cycle the boot graph.
  const { templateStore } = await import("../../../../templates/templateStore");
  const spec = (await templateStore.graphForFlow(ctx.flow.id))?.byKey.get(nodeKey);
  // rawInput `{}`: the mapped fields alone — the caller overlays them onto
  // its own trigger input
  const mapped = await evalInputMapOver({
    nodeKey,
    rawInput: {},
    ctxMap: await buildFlowContext(ctx),
    inputMap: spec?.inputMap ?? {},
  });
  return (mapped ?? {}) as Record<string, unknown>;
};
