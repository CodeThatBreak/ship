import { FLOW_STATUS } from '@/constants/flow';
import type { Node } from '@/types/flow';

/** The mid-run input hold's artifact kind (agent-converse-input-wait §3.3) —
 *  the client-safe mirror of the engine's `ARTIFACT_KIND.INPUT_REQUEST`
 *  (lib/engine/constants/vocabulary.ts). The client never imports lib/: the
 *  kind arrives through the flow snapshot's per-node artifact rows. */
export const INPUT_REQUEST_ARTIFACT_KIND = 'input_request';

/** The waiting status's chip copy (agent-converse-input-wait §3.8): the hold
 *  is either the agent's durable question (the input_request artifact) or a
 *  wait_for event source. */
export const WAITING_STATUS_COPY = {
  FOR_INPUT: 'waiting for your input',
  ON_SOURCE: 'waiting on',
} as const;

/**
 * The node sits on the mid-run input hold: it is `waiting` and the snapshot's
 * per-node artifact rows carry the `input_request` question artifact — the
 * discriminator (§3.8, D1) between "waiting for your input" and "waiting on
 * an event source".
 */
export const isWaitingForInput = (node: Node): boolean =>
  node.status === FLOW_STATUS.WAITING && node.artifacts.some(artifact => artifact.kind === INPUT_REQUEST_ARTIFACT_KIND);

/**
 * The chip copy for a node's waiting status: "waiting for your input" when
 * the input hold holds, "waiting on <source>" when a wait_for source is
 * declared, plain "waiting" otherwise.
 */
export const waitingStatusCopy = (node: Node): string => {
  if (isWaitingForInput(node)) {
    return WAITING_STATUS_COPY.FOR_INPUT;
  }
  const source = node.trigger?.waitFor;
  return source ? `${WAITING_STATUS_COPY.ON_SOURCE} ${source}` : FLOW_STATUS.WAITING;
};
