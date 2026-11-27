import "server-only";

import type { RunOutcome } from "../../../shared/nodeSharedExports";
import { MERGED_MR_STATES } from "../../resolve/constants/mrStates";
import type { PipelineOutput } from "../schema";
import { watchTerminal } from "./watchTerminal";

/**
 * The G4 MR-state release terminal (pipeline-external-watch.md §G4): a
 * merged/closed MR — the raw host `state` carried by the head lookup's
 * fetched CR — publishes a terminal `done` BEFORE the supersede, fix, and
 * auto-trigger machinery, so a merged MR never gets an engine-triggered
 * pipeline and never deadlines. The output carries the LAST-SEEN pipeline
 * status parsed from durable progress (the same parse the deadline terminal
 * uses), never the current head pipeline — a still-running pipeline at merge
 * time is not followed; the MR state wins (trade-off #4). Gate mode
 * publishes the loop's fix count; watch mode composes the
 * {@link watchTerminal} shape (`watchOnly: true`). Returns null when the
 * state is not merged/closed — the loop keeps polling.
 */
export const mrStateRelease = (
  mrState: string | null,
  mrIid: number,
  lastSeen: string | null,
  fixes: number,
  watchMode: boolean,
  branchName: string | null | undefined,
): RunOutcome | null => {
  const closedState = MERGED_MR_STATES.find((s) => s === mrState);
  if (!closedState) return null;
  const [seenId, seenStatus = "unknown"] = lastSeen?.split(":") ?? [];
  const watched = seenId == null ? null : Number(seenId);
  const msg = `MR !${mrIid} was ${closedState} — the gate releases with the recorded pipeline status`;
  if (watchMode) {
    return watchTerminal(watched, seenStatus, msg, branchName, false, closedState);
  }
  return {
    status: "done",
    output: {
      pipelineId: watched,
      status: seenStatus,
      fixes,
      branchName: branchName ?? undefined,
      mrState: closedState,
    } satisfies PipelineOutput,
    event: msg,
    eventData: { mrState: closedState },
    reply: msg,
  };
};
