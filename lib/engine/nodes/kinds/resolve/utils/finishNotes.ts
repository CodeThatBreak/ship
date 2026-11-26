import "server-only";

/**
 * Pure note builders for the resolve finalize pipeline: the artifact content,
 * the run's push-state story for the lifecycle event, and the composed
 * lifecycle event line. No I/O — the finisher owns when they are emitted.
 */
import { TemplateRenderer } from "../../../shared/templateRenderer";
import { PUSH_STATE, type PushState } from "../constants/pushState";
import { PUSH_FAILURE_CLASSES, type PushFailureClass } from "../../mergeRequest/utils/classifyPushFailure";
import type { ResolveAgentResponse, ResolveCommentDecision, ResolveInput } from "../schema";

/** Artifact content: the agent's summary plus the rendered per-comment decision list. */
export const artifactContent = (response: ResolveAgentResponse): string => {
  const decisionLine = (d: ResolveCommentDecision): string =>
    `- [${d.id}] ${d.action}${d.reply ? ` — replied: ${d.reply}` : ""}${d.note ? ` (${d.note})` : ""}`;
  return TemplateRenderer.compose(response.summary)
    .addBlankLine()
    .addLines(response.decisions.map(decisionLine))
    .build();
};

/** The run's push-state story for the lifecycle event (§6A: the states read
 *  differently — "fixes pushed" vs "fixes committed locally but push failed"). */
export const pushNote = (pushState: PushState, failedPush: string | null): string => {
  switch (pushState) {
    case PUSH_STATE.PUSHED:
      return " — fixes pushed";
    case PUSH_STATE.LOCAL_ONLY:
      return failedPush
        ? ` — fixes committed locally but push failed: ${failedPush.slice(0, 200)}`
        : " — fixes committed locally but not pushed";
    case PUSH_STATE.UNKNOWN:
      return " — MR state could not be verified";
    default:
      return "";
  }
};

export const finishEvent = (
  input: ResolveInput,
  counts: { resolved: number; replied: number; hostFailures: number },
  pushState: PushState,
  failedPush: string | null,
  terminalPush: string | null = null,
  authFailure = false,
): string =>
  `resolved ${counts.resolved} thread(s), replied ${counts.replied}` +
  `${input.branchName ? ` (${input.branchName})` : ""}` +
  (terminalPush
    ? ` — ${terminalPush}` // a terminal push story replaces the generic push note
    : pushNote(pushState, failedPush)) +
  `${counts.hostFailures ? ` — ${counts.hostFailures} host effect(s) failed` : ""}` +
  (authFailure ? ` — ${AUTH_FAILURE_NOTE}` : "");

/**
 * Push-failure event copy emitted inside `pushLocalBranch` (the finisher owns
 * when; this file owns the words — one visibility surface for the push story).
 */

/** Infra push failure (F-R9): the network/VPN/credential-env degrade copy. */
export const pushFailedNote = (branch: string, detail: string): string =>
  `push of branch ${branch} failed: ${detail.slice(0, 300)}`;

/** Push denied by the host's rights (F-R7): no repair turn exists — name the permission. */
export const pushDeniedNote = (branch: string): string =>
  `push of branch ${branch} denied by the git host — the flow's credentials may not push to this branch; replies will post, threads stay open`;

/**
 * Repairable push rejection with `repair: false` (the pre-run flush, F-R10):
 * classify + show, spend no repair turn — finalize owns repair.
 */
export const pushDeferredNote = (branch: string, failureClass: PushFailureClass): string =>
  failureClass === PUSH_FAILURE_CLASSES.REBASE
    ? `push of branch ${branch} rejected: the remote moved ahead — a rebase is needed; the run continues`
    : `push of branch ${branch} rejected by a repo hook — the run continues`;

/** Terminal re-push failure after the rebase repair turn (F-R6). */
export const rebaseTerminalNote = (branch: string): string =>
  `remote moved ahead and the rebase did not land — rebase ${branch} manually and retry`;

/** Terminal re-push failure after the hook repair turn (F-R8) — today's loud copy. */
export const hookTerminalNote = (branch: string, detail: string): string =>
  `the repo's hooks rejected branch ${branch} again after the fix turn — fix the code and retry the node: ${detail.slice(0, 500)}`;

/** Permanent host-auth failure on effects (F-R18): the token/scope copy. */
export const AUTH_FAILURE_NOTE =
  "host authentication failed (401/403) — check the git host token and its scope; effects could not be applied";
