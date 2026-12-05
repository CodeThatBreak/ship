import "server-only";

import type { RunOutcome } from "../../../shared/nodeSharedExports";
import { MR_STATE_GATE_REPLY, mrStateGateEvent } from "../constants/mrStateGate";

/**
 * The D1 MR-state gate's terminal (review-standalone-flows.md): a
 * merged/closed MR publishes a terminal `done` with zero comments, the
 * `posted: 0` artifact (the review run's existing artifact shape), and the
 * explicit skip event — the resolve F-R13 shape, worded for review. Pure
 * outcome shaping; the caller applies it through `applyOutcome`.
 */
export const mrStateGateOutcome = (
  mrIid: number,
  branchName: string | null,
  parseOutput: (output: { comments: number; branchName?: string }) => Record<string, unknown>,
): RunOutcome => ({
  status: "done",
  output: parseOutput({ comments: 0, branchName: branchName ?? undefined }),
  artifact: {
    kind: "review",
    content: "",
    meta: { posted: 0, postedHashes: [], mrIid, branchName: branchName ?? undefined },
  },
  event: mrStateGateEvent(mrIid),
  reply: MR_STATE_GATE_REPLY,
});
