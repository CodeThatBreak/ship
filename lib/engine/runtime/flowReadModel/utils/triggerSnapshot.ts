import "server-only";

import type { NodeTriggerSnapshot } from "@/types/flow";
import { parseNodeTrigger } from "../../../templates/nodeTrigger";

/**
 * A graph spec's stored trigger → the client's runtime snapshot shape
 * (`NodeTriggerSnapshot`). The canonical parser (`templates/nodeTrigger.ts`)
 * is the normalizer — it accepts either wait-key spelling and rejects
 * everything the engine would not run.
 *
 * Read paths stay feed-tolerant (same posture as `jsonPayload` /
 * `parseRowTolerant`): a stored trigger the parser rejects — never written by
 * the current save path — falls back to a projection of the raw record
 * instead of failing the whole flow snapshot.
 */
export const triggerSnapshotOf = (raw: unknown): NodeTriggerSnapshot | undefined => {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  try {
    return parseNodeTrigger(raw);
  } catch {
    const rec = raw as Record<string, unknown>;
    const waitFor = rec.wait_for ?? rec.waitFor;
    return {
      type: typeof rec.type === "string" ? rec.type : "auto",
      waitForApproval: rec.wait_for_approval === true || rec.waitForApproval === true,
      ...(typeof rec.minutes === "number" ? { minutes: rec.minutes } : {}),
      ...(typeof waitFor === "string" ? { waitFor } : {}),
    };
  }
};
