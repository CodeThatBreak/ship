import "server-only";

import type { RunOutcome } from "../../../shared/nodeSharedExports";
import type { PipelineOutput } from "../schema";

/**
 * The watch-mode terminal payload (pipeline-external-watch.md §E): a zero
 * fix budget publishes `done` — the honest pipeline status rides the output
 * blob with `watchOnly: true` and `fixes: 0` (no fix run ever starts in
 * watch mode) — and the chain advances through the normal `afterSuccess`
 * effect. One builder for the success, failed, canceled/skipped, and
 * deadline terminals so the watch shape can never drift between them.
 *
 * The G4 MR-state release composes here too: when the gate releases on a
 * merged/closed MR in watch mode, `mrState` rides the same shape (the call
 * site passes the last-seen status — the MR state wins over the head
 * pipeline, trade-off #4).
 */
export const watchTerminal = (
  pipelineId: number | null,
  status: string,
  event: string,
  branchName: string | null | undefined,
  timedOut: boolean,
  /** present only on the G4 release — the merged/closed host state */
  mrState?: PipelineOutput["mrState"],
): RunOutcome => ({
  status: "done",
  output: {
    pipelineId,
    status,
    fixes: 0,
    branchName: branchName ?? undefined,
    ...(timedOut ? { timedOut: true } : {}),
    ...(mrState ? { mrState } : {}),
    watchOnly: true,
  } satisfies PipelineOutput,
  event,
  eventData: timedOut
    ? { timedOut: true }
    : { pipelineId, ...(mrState ? { mrState } : {}) },
  reply: event,
});
