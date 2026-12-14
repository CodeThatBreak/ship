import 'server-only';

/**
 * Pure note builders for the resolve finalize pipeline: the artifact content,
 * the run's push-state story for the lifecycle event, and the composed
 * lifecycle event line. No I/O — the finisher owns when they are emitted.
 */
import { TemplateComposer } from '../../../shared/templateComposer';
import { PUSH_STATE, type PushState } from '../constants/pushState';
import { PUSH_FAILURE_CLASSES, type PushFailureClass } from '../../mergeRequest/utils/classifyPushFailure';
import type { ResolveAgentResponse, ResolveCommentDecision, ResolveInput } from '../schema';

/** Artifact content: the agent's summary plus the rendered per-comment decision list. */
export const artifactContent = (response: ResolveAgentResponse): string => {
  const decisionLine = (d: ResolveCommentDecision): string =>
    `- [${d.id}] ${d.action}${d.reply ? `Replied: ${d.reply}` : ''}${d.note ? ` (${d.note})` : ''}`;
  return TemplateComposer.compose(response.summary)
    .addBlankLine()
    .addLines(response.decisions.map(decisionLine))
    .build();
};

/** The run's push-state story for the lifecycle event (§6A: the states read
 *  differently — "fixes pushed" vs "fixes committed locally but push failed"). */
export const pushNote = (pushState: PushState, failedPush: string | null): string => {
  switch (pushState) {
    case PUSH_STATE.PUSHED:
      return 'Fixes pushed';
    case PUSH_STATE.LOCAL_ONLY:
      return failedPush
        ? `Fixes committed locally but push failed: ${failedPush.slice(0, 200)}`
        : 'Fixes committed locally but not pushed';
    case PUSH_STATE.UNKNOWN:
      return 'MR state could not be verified';
    default:
      return '';
  }
};

export const finishEvent = (
  input: ResolveInput,
  counts: { resolved: number; replied: number; hostFailures: number },
  pushState: PushState,
  failedPush: string | null,
  terminalPush: string | null = null,
  authFailure = false,
  mergedMidRun = false
): string =>
  `resolved ${counts.resolved} thread(s), replied ${counts.replied}` +
  `${input.branchName ? ` (${input.branchName})` : ''}` +
  (terminalPush
    ? `${terminalPush}` // a terminal push story replaces the generic push note
    : pushNote(pushState, failedPush)) +
  `${counts.hostFailures ? `${counts.hostFailures} host effect(s) failed` : ''}` +
  (authFailure ? `${AUTH_FAILURE_NOTE}` : '') +
  (mergedMidRun ? `${MR_MERGED_MIDRUN_NOTE}` : '');

/**
 * Push-failure event copy emitted inside `pushLocalBranch` (the finisher owns
 * when; this file owns the words — one visibility surface for the push story).
 */

/** Infra push failure (F-R9): the network/VPN/credential-env degrade copy. */
export const pushFailedNote = (branch: string, detail: string): string =>
  `push of branch ${branch} failed: ${detail.slice(0, 300)}`;

/** Push denied by the host's rights (F-R7): no repair turn exists — name the permission. */
export const pushDeniedNote = (branch: string): string =>
  `push of branch ${branch} denied by the git host. The flow's credentials may not push to this branch; replies will post, threads stay open`;

/**
 * Repairable push rejection with `repair: false` (the pre-run flush, F-R10):
 * classify + show, spend no repair turn — finalize owns repair.
 */
export const pushDeferredNote = (branch: string, failureClass: PushFailureClass): string =>
  failureClass === PUSH_FAILURE_CLASSES.REBASE
    ? `push of branch ${branch} rejected: the remote moved ahead. A rebase is needed; the run continues`
    : `push of branch ${branch} rejected by a repo hook. The run continues`;

/** Terminal re-push failure after the rebase repair turn (F-R6). */
export const rebaseTerminalNote = (branch: string): string =>
  `remote moved ahead and the rebase did not land. Rebase ${branch} manually and retry`;

/** Terminal re-push failure after the hook repair turn (F-R8) — today's loud copy. */
export const hookTerminalNote = (branch: string, detail: string): string =>
  `the repo's hooks rejected branch ${branch} again after the fix turn. Fix the code and retry the node: ${detail.slice(0, 500)}`;

/** Permanent host-auth failure on effects (F-R18): the token/scope copy. */
export const AUTH_FAILURE_NOTE =
  'host authentication failed (401/403). Check the git host token and its scope; effects could not be applied';

// ── the MR-state gate + concurrent-push attribution (F-R11/R13/R14) ────────

/** F-R13: the MR merged/closed before the run — the skip event's copy. */
export const MR_MERGED_BEFORE_EVENT = 'MR merged/closed. Nothing to resolve';

/** F-R13: the MR merged/closed before the run — the panel reply. */
export const MR_MERGED_BEFORE_REPLY = 'The MR is merged/closed. Nothing to resolve.';

/** F-R14: the ONE planner warning when the MR closed mid-run (not per-thread). */
export const MR_MERGED_MIDRUN_WARNING = 'the MR is merged/closed. Thread closes are skipped; replies still post';

/** F-R14: the finishEvent segment appended when the MR merged/closed mid-run. */
export const MR_MERGED_MIDRUN_NOTE = 'MR merged/closed mid-run; closes skipped';

/**
 * F-R11: the MR head moved during the run but the movement is not this run's
 * commits (no own flush push, the local head not contained in the fetched
 * `origin/<branch>`) — the attribution event's copy.
 */
export const CONCURRENT_PUSH_NOTE =
  "the MR head moved during the run but the movement is not this run's commits. A concurrent push on the branch; threads stay open";

/** F-R12: a deleted `origin/<branch>` — the push-skip copy (never re-create the ref). */
export const remoteBranchGoneNote = (branch: string): string =>
  `the remote branch ${branch} is gone from origin. The push is skipped so a ref the MR no longer tracks is not re-created; threads stay open`;

/** T18: the fetch-probe itself failed (network/auth) — nothing is known about
 *  the ref; degrade as infra (next cycle retries), never report it deleted. */
export const remoteBranchProbeFailedNote = (branch: string, detail: string): string =>
  `could not verify remote branch ${branch} (fetch failed: ${detail.slice(0, 300)}). The push is skipped this cycle and retried next cycle; threads stay open`;
