import "server-only";

import {
  NODE_TRIGGER_TYPE,
  NODE_TRIGGER_TYPES,
  WAIT_FOR_SOURCES,
  type NodeTriggerType,
  type WaitForSource,
} from "../constants/triggers";
import { NodeTriggerError } from "./nodeTriggerError";

/**
 * The canonical runtime node trigger (node-trigger-approval-split-plan §2) —
 * the ONE normalized shape the engine reads. `waitForApproval` is the
 * independent approval gate, always present.
 */
export interface NodeTrigger {
  /** auto | manual | debounced */
  type: NodeTriggerType;
  /** normalized approval gate — always present at runtime (false = no hold) */
  waitForApproval: boolean;
  /** event source the node waits on before it can run: pipeline | comments | webhook | timer */
  waitFor?: WaitForSource;
  /** debounced quiet-period minutes (or the timer wait for waitFor: "timer") */
  minutes?: number;
}

/** Accept either spelling of the drifted wait keys: stored rows + the editor
 *  draft use snake_case (`wait_for`, `wait_for_approval`), runtime snapshots
 *  and the client Node type use camelCase (`waitFor`, `waitForApproval`).
 *  snake_case wins when both are present (it is the stored format). */
const eitherKey = (rec: Record<string, unknown>, snake: string, camel: string): unknown =>
  rec[snake] ?? rec[camel];

const isNodeTriggerType = (v: string): v is NodeTriggerType =>
  (NODE_TRIGGER_TYPES as readonly string[]).includes(v);

const isWaitForSource = (v: string): v is WaitForSource =>
  (WAIT_FOR_SOURCES as readonly string[]).includes(v);

/** Parse and normalize any accepted node-trigger payload into the canonical
 *  runtime shape. Throws `NodeTriggerError` (never returns a fallback) for
 *  non-mapping input, unknown trigger types, wrong-typed `minutes` /
 *  `wait_for` / `wait_for_approval`, and the unsupported debounced + approval
 *  combination. An absent `type` defaults to "auto" — matching the store's
 *  write-time normalizer. */
export const parseNodeTrigger = (record: unknown): NodeTrigger => {
  if (record == null || typeof record !== "object" || Array.isArray(record)) {
    throw new NodeTriggerError("node trigger must be a mapping");
  }
  const rec = record as Record<string, unknown>;

  const type = typeof rec.type === "string" ? rec.type : NODE_TRIGGER_TYPE.AUTO;
  if (!isNodeTriggerType(type)) {
    throw new NodeTriggerError(
      `unknown node trigger type "${type}" — use one of: ${NODE_TRIGGER_TYPES.join(", ")}`,
    );
  }

  let minutes: number | undefined;
  if (rec.minutes != null) {
    if (typeof rec.minutes !== "number" || !Number.isFinite(rec.minutes) || rec.minutes < 0) {
      throw new NodeTriggerError(
        `invalid node trigger minutes "${String(rec.minutes)}" — must be a non-negative number`,
      );
    }
    minutes = rec.minutes;
  }

  const rawWaitFor = eitherKey(rec, "wait_for", "waitFor");
  let waitFor: WaitForSource | undefined;
  if (rawWaitFor != null) {
    if (typeof rawWaitFor !== "string" || !isWaitForSource(rawWaitFor)) {
      throw new NodeTriggerError(
        `unknown wait_for source "${String(rawWaitFor)}" — use one of: ${WAIT_FOR_SOURCES.join(", ")}`,
      );
    }
    waitFor = rawWaitFor;
  }

  const rawWaitForApproval = eitherKey(rec, "wait_for_approval", "waitForApproval");
  let waitForApprovalFlag: boolean | undefined;
  if (rawWaitForApproval != null) {
    if (typeof rawWaitForApproval !== "boolean") {
      throw new NodeTriggerError(
        `invalid wait_for_approval "${String(rawWaitForApproval)}" — must be a boolean`,
      );
    }
    waitForApprovalFlag = rawWaitForApproval;
  }

  // the data migration (node-trigger-approval-split-plan §8) rewrote every
  // stored `type: "approval"` to `{type: "auto", wait_for_approval: true}` —
  // the type is out of NODE_TRIGGER_TYPES, so it fails loudly above.

  if (type === NODE_TRIGGER_TYPE.DEBOUNCED && waitForApprovalFlag === true) {
    throw new NodeTriggerError(
      "a debounced node cannot hold for approval — use auto or manual with wait_for_approval, or drop the approval gate",
    );
  }

  return { type, waitForApproval: waitForApprovalFlag ?? false, waitFor, minutes };
};
