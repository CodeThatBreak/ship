/**
 * The worktree step's derived view (client-safe): its tracker status and its
 * activity rows — the ensure markers, the per-step dep-setup rows, the deps
 * outcome, and the failure rows. Rows classify by their `worktree.*` code
 * only; uncoded rows (including the free-form dep-setup log stream) render
 * nothing.
 *
 * Promoted from the verify panel (§2.4) — the verify timeline and the shared
 * WorktreeStepCard render the same rows.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE } from '@/constants/events';
import type { TimelineActivity } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { depsStepLifecycleOf, DEPS_STEP_LABEL, type DepsStepKey } from '../constants/depsSteps';
import { activityGroupOfEvent, chronologicalEventsOf, worktreeFactsOf } from './worktreeFacts';
import type { WorktreeFacts, WorktreeStepStatus } from '../types/worktreeFacts';

const boolOrNull = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

const clockTimeOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
};

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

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

/** One row per worktree-group signal, with the paired markers collapsed in
 *  place: the ensure's setup→ready markers land on one row (the ready label
 *  over the binding detail), the deps pass's setup→outcome markers and each
 *  step's started→finished markers land on one row (the finished state's
 *  duration in the meta) — "Dependency install" is one row that closes with
 *  its duration, not a "…done" twin. A finished marker whose started row fell
 *  out of the 500-event ring buffer is dropped rather than twinned. An open
 *  (not-yet-finished) step row spins until its finished marker pairs in —
 *  unless the run is terminal, where a dead mid-step row must not spin. */
/** `terminal` = the run is over: a step row left open by a dead run must not
 *  keep spinning in the historical view. */
export const worktreeActivitiesOf = (
  nodeEvents: FeedEvent[],
  opts?: { terminal?: boolean }
): TimelineActivity[] => {
  const terminal = opts?.terminal === true;
  const facts = worktreeFactsOf(nodeEvents);
  const rows: TimelineActivity[] = [];
  // the open rows a later marker pairs back into (same slot, evolved state)
  let openBindingRow: TimelineActivity | null = null;
  let openDepsRow: TimelineActivity | null = null;
  let depsRowStartedIso: string | null = null;
  const openStepRows = new Map<DepsStepKey, TimelineActivity>();
  for (const e of chronologicalEventsOf(nodeEvents)) {
    if (e.code == null) continue;
    if (activityGroupOfEvent(e) !== ACTIVITY_GROUP.WORKTREE) continue;
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE && e.type !== FLOW_EVENT_TYPE.ERROR) continue;
    const message = e.message ?? '';
    // the dep-setup pipeline's per-step rows — the "which step of the setup is
    // running" state: the started marker opens the step's row, the finished
    // marker closes it in place (its duration moves into the meta).
    const stepLifecycle = depsStepLifecycleOf(e.code);
    if (stepLifecycle != null) {
      const { step: stepKey, phase } = stepLifecycle;
      const label = DEPS_STEP_LABEL[stepKey];
      if (phase === 'started') {
        const row: TimelineActivity = {
          id: e.id,
          kind: 'deps',
          label,
          detail: clockTimeOf(e.createdAt),
          spinning: !terminal,
        };
        rows.push(row);
        openStepRows.set(stepKey, row);
      } else {
        // Pair back into the started row when it is in the window; a finished
        // marker whose started row fell out of the ring buffer is dropped —
        // rendering it alone twins the step ("<label> done" + "<label>").
        const durationMs = numberOrNull(e.data?.durationMs);
        const open = openStepRows.get(stepKey);
        openStepRows.delete(stepKey);
        if (open != null) {
          open.meta = durationMs != null ? durationTextOf(durationMs) : null;
          open.metaTone = 'success';
          open.spinning = false;
        }
      }
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_SETUP_STARTED) {
      const row: TimelineActivity = { id: e.id, kind: 'worktree', label: 'Setting up worktree', detail: facts.branch ?? undefined };
      rows.push(row);
      openBindingRow = row;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_READY) {
      // per-row truth: the row's own data.reused (facts.reused — the last
      // ready row — is the tiebreak)
      const reused = boolOrNull(e.data?.reused) ?? facts.reused;
      const label = reused === true ? 'Worktree reused' : 'Worktree created';
      if (openBindingRow != null) {
        openBindingRow.label = label;
        openBindingRow.detail = facts.dir ?? openBindingRow.detail;
      } else {
        rows.push({ id: e.id, kind: 'worktree', label, detail: facts.dir ?? undefined });
      }
      openBindingRow = null;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_CHECKOUT) {
      if (openBindingRow != null) {
        openBindingRow.label = 'Running in the registered checkout';
        openBindingRow.detail = facts.dir ?? openBindingRow.detail;
      } else {
        rows.push({ id: e.id, kind: 'worktree', label: 'Running in the registered checkout', detail: facts.dir ?? undefined });
      }
      openBindingRow = null;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_DEPS_STARTED) {
      const row: TimelineActivity = { id: e.id, kind: 'deps', label: 'Deps setup', detail: facts.depsPolicy ?? undefined };
      rows.push(row);
      openDepsRow = row;
      depsRowStartedIso = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_DEPS_READY) {
      // the pass's outcome closes the setup row in place: the actions summary
      // takes the detail slot, the pass's span moves into the meta
      const spanMs =
        depsRowStartedIso != null ? new Date(e.createdAt).getTime() - new Date(depsRowStartedIso).getTime() : null;
      const meta = spanMs != null && spanMs >= 0 ? durationTextOf(spanMs) : null;
      if (openDepsRow != null) {
        openDepsRow.label = 'Deps ready';
        openDepsRow.detail = facts.depsActions ?? openDepsRow.detail;
        openDepsRow.meta = meta;
        openDepsRow.metaTone = 'success';
      } else {
        rows.push({ id: e.id, kind: 'deps', label: 'Deps ready', detail: facts.depsActions ?? undefined, meta, metaTone: 'success' });
      }
      openDepsRow = null;
      depsRowStartedIso = null;
      continue;
    }
    const depsFailed = e.code === EVENT_CODE.WORKTREE_DEPS_FAILED;
    const setupFailed = e.code === EVENT_CODE.WORKTREE_SETUP_FAILED;
    if (depsFailed || setupFailed) {
      rows.push({ id: e.id, kind: 'error', label: message });
    }
  }
  if (rows.length === 0) {
    rows.push(hintRow('worktree-hint', 'The flow worktree is set up before the run proceeds.'));
  }
  return rows;
};
