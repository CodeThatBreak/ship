import "server-only";

import { NODE_KEYS } from "../../../constants/nodeKeys";
import { nodeRegistry } from "../../../nodes/registry";
import { templateStore } from "../../../templates/templateStore";

/**
 * Whether a node is an MR-producing one — the reconcile matrix's scope guard
 * for the MR-less stuck-state rows: only the SDLC build (`chainRole` BUILD)
 * reverts on a missing MR. Plan nodes and branch-choice nodes also rest in
 * `approved`/`done` legitimately while the flow continues; reverting those
 * would break live flows.
 */
export const isMrProducingNode = async (flowId: string, nodeKey: string): Promise<boolean> => {
  const spec = (await templateStore.graphForFlow(flowId))?.byKey.get(nodeKey);
  const def = spec?.defKey ? nodeRegistry.maybe(spec.defKey) : nodeRegistry.maybe(nodeKey);
  return def?.chainRole === NODE_KEYS.BUILD;
};
