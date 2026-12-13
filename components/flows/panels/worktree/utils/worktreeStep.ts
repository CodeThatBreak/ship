/**
 * The worktree step's derived view (client-safe): its tracker status and its
 * activity rows — the ensure markers, the dep-setup log stream, the deps
 * outcome, and the failure rows. Coded rows classify by their `worktree.*`
 * code; pre-code rows (`code == null`) fall back to the message regexes.
 *
 * Promoted from the verify panel (§2.4) — the verify timeline and the shared
 * WorktreeStepCard render the same rows.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE } from '@/constants/events';
import type { TimelineActivity } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { isDepsStepKey, DEPS_STEP_LABEL } from '../constants/depsSteps';
import {
  WORKTREE_CHECKOUT,
  WORKTREE_DEPS_FAILED,
  WORKTREE_DEPS_READY,
  WORKTREE_DEPS_STARTED,
  WORKTREE_READY,
  WORKTREE_SETUP_FAILED,
  WORKTREE_SETUP_STARTED,
  activityGroupOfEvent,
  worktreeFactsOf,
} from './worktreeFacts';
import type { WorktreeFacts, WorktreeStepStatus } from '../types/worktreeFacts';

const boolOrNull = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

const clockTimeOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
};

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const stringOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const hintRow = (id: string, label: string): TimelineActivity => ({ id, kind: 'info', label });

/** "1.2s" / "1:04" — a finished step's duration text. */
const durationTextOf = (ms: number): string => {
  const seconds = Math.max(ms, 0) / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};

/** The worktree step's tracker status. `settled` is the caller's positive
 *  evidence that the ensure finished regardless of the ready marker (the
 *  verify panel passes sandbox-provisioning evidence — the engine sequences
 *  worktree strictly first; the shared card passes `facts.readyAt != null`).
 *
 *  The engine emits the binding marker (`worktree.ready`) BEFORE the dep-setup
 *  pipeline runs, so "done" is NOT the ready marker when this ensure started a
 *  deps pass: the pass belongs to this run when it began after the binding
 *  marker (`depsStartedAt > readyAt`), and while it has no landed outcome
 *  (`yarn install`, cache copy, the setup command — minutes of work) the step
 *  stays active. A reuse with no new deps pass is done at the ready marker. */
export const worktreeStatusOf = (
  facts: WorktreeFacts,
  running: boolean,
  terminal: boolean,
  settled: boolean
): WorktreeStepStatus => {
  if (facts.fatalFailure != null) return 'failed';
  const depsThisRun =
    facts.depsStartedAt != null && facts.readyAt != null && facts.depsStartedAt > facts.readyAt;
  const depsOpen = depsThisRun && facts.depsOutcomeAt == null;
  if (depsOpen) return running ? 'active' : terminal ? 'failed' : 'pending';
  const depsDone = depsThisRun && facts.depsOutcomeAt != null;
  const done = (facts.readyAt != null && !depsThisRun) || depsDone || settled;
  if (done) return 'done';
  if (terminal) return facts.startedAt != null ? 'failed' : 'skipped';
  return running ? 'active' : 'pending';
};

/** One row per worktree-group signal: the ensure markers, the dep-setup log
 *  stream, the deps outcome, and the failure rows. */
export const worktreeActivitiesOf = (nodeEvents: FeedEvent[]): TimelineActivity[] => {
  const facts = worktreeFactsOf(nodeEvents);
  const rows: TimelineActivity[] = [];
  for (const e of nodeEvents) {
    if (activityGroupOfEvent(e) !== ACTIVITY_GROUP.WORKTREE) continue;
    if (e.type === FLOW_EVENT_TYPE.LOG) {
      rows.push({ id: e.id, kind: 'terminal', label: e.message ?? 'setup log', detail: clockTimeOf(e.createdAt) });
      continue;
    }
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE && e.type !== FLOW_EVENT_TYPE.ERROR) continue;
    const message = e.message ?? '';
    // the dep-setup pipeline's per-step rows — the "which step of the setup is
    // running" state (a finished step shows its duration; a still-open one is
    // the step in flight). The free-form log rows below remain the detail.
    if (e.code === EVENT_CODE.WORKTREE_DEPS_STEP_STARTED || e.code === EVENT_CODE.WORKTREE_DEPS_STEP_FINISHED) {
      const stepKey = stringOf(e.data?.step);
      if (stepKey != null && isDepsStepKey(stepKey)) {
        const label = DEPS_STEP_LABEL[stepKey];
        if (e.code === EVENT_CODE.WORKTREE_DEPS_STEP_STARTED) {
          rows.push({ id: e.id, kind: 'deps', label, detail: clockTimeOf(e.createdAt) });
        } else {
          const durationMs = numberOrNull(e.data?.durationMs);
          rows.push({
            id: e.id,
            kind: 'deps',
            label: `${label} done`,
            detail: clockTimeOf(e.createdAt),
            meta: durationMs != null ? durationTextOf(durationMs) : null,
            metaTone: 'success',
          });
        }
      }
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_SETUP_STARTED ||
      (e.code == null && WORKTREE_SETUP_STARTED.test(message))
    ) {
      rows.push({ id: e.id, kind: 'worktree', label: 'Setting up worktree', detail: facts.branch ?? undefined });
      continue;
    }
    const readyMatch = e.code == null ? WORKTREE_READY.exec(message) : null;
    if (e.code === EVENT_CODE.WORKTREE_READY || readyMatch) {
      // per-row truth: the row's own data.reused (facts.reused — the last
      // ready row — is the tiebreak); the regex capture is the pre-code
      // fallback
      const reused =
        readyMatch != null ? readyMatch[1] === 'reused' : (boolOrNull(e.data?.reused) ?? facts.reused);
      rows.push({
        id: e.id,
        kind: 'worktree',
        label: reused === true ? 'Worktree reused' : 'Worktree created',
        detail: facts.dir ?? undefined,
      });
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_CHECKOUT || (e.code == null && WORKTREE_CHECKOUT.test(message))) {
      rows.push({ id: e.id, kind: 'worktree', label: 'Running in the registered checkout', detail: facts.dir ?? undefined });
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_DEPS_STARTED ||
      (e.code == null && WORKTREE_DEPS_STARTED.test(message))
    ) {
      rows.push({ id: e.id, kind: 'deps', label: 'Deps setup', detail: facts.depsPolicy ?? undefined });
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_DEPS_READY ||
      (e.code == null && WORKTREE_DEPS_READY.test(message))
    ) {
      rows.push({ id: e.id, kind: 'deps', label: 'Deps ready', detail: facts.depsActions ?? undefined });
      continue;
    }
    const depsFailed =
      e.code === EVENT_CODE.WORKTREE_DEPS_FAILED || (e.code == null && WORKTREE_DEPS_FAILED.test(message));
    const setupFailed =
      e.code === EVENT_CODE.WORKTREE_SETUP_FAILED || (e.code == null && WORKTREE_SETUP_FAILED.test(message));
    if (depsFailed || setupFailed) {
      rows.push({ id: e.id, kind: 'error', label: message });
    }
  }
  if (rows.length === 0) {
    rows.push(hintRow('worktree-hint', 'The flow worktree is set up before the run proceeds.'));
  }
  return rows;
};
