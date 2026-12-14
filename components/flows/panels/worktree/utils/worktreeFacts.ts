/**
 * The worktree ensure's observable facts, read from the flow's event feed
 * (client-safe): one row per worktree-group signal. Rows classify by their
 * `worktree.*` code (docs/plans/event-codes-plan.md) and take the values
 * from named `data` keys (`branch`, `worktree`, `reused`, `dir`, `policy`,
 * `actions`); uncoded rows carry no worktree facts and are ignored here.
 *
 * Promoted from the verify panel (§2.4) — every worktree-running panel renders
 * the same facts.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE, type ActivityGroup } from '@/constants/events';
import { depsStepLifecycleOf } from '../constants/depsSteps';
import type { WorktreeFacts } from '../types/worktreeFacts';

const stringOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const boolOrNull = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

const ACTIVITY_GROUP_VALUES: ReadonlySet<string> = new Set(Object.values(ACTIVITY_GROUP));

/** Column-first activity-group read (docs/plans/event-codes-plan.md): the
 *  `activityGroup` column validated against `ACTIVITY_GROUP`; rows without
 *  the column fall back to the stamped `data.activityGroup` key, also
 *  validated (the verify panel's sandbox classification still reads legacy
 *  rows through this shared helper). Returns undefined when neither carries
 *  a known group. */
export const activityGroupOfEvent = (e: FeedEvent): ActivityGroup | undefined => {
  if (e.activityGroup != null && ACTIVITY_GROUP_VALUES.has(e.activityGroup)) {
    return e.activityGroup as ActivityGroup;
  }
  const dataGroup = e.data?.activityGroup;
  if (e.code == null && typeof dataGroup === 'string' && ACTIVITY_GROUP_VALUES.has(dataGroup)) {
    return dataGroup as ActivityGroup;
  }
  return undefined;
};

/** The events in emission order (`createdAt`, then `id` — the feed's own
 *  ordering): pairing started/finished markers must not depend on the
 *  caller's array order. */
export const chronologicalEventsOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  [...nodeEvents].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

export const worktreeFactsOf = (nodeEvents: FeedEvent[]): WorktreeFacts => {
  const facts: WorktreeFacts = {
    branch: null,
    dir: null,
    reused: null,
    registeredCheckout: false,
    depsPolicy: null,
    depsActions: null,
    startedAt: null,
    readyAt: null,
    depsStartedAt: null,
    depsOutcomeAt: null,
    depsSteps: [],
    fatalFailure: null,
    depsFailure: null,
  };
  for (const e of chronologicalEventsOf(nodeEvents)) {
    if (e.code == null) continue;
    if (activityGroupOfEvent(e) !== ACTIVITY_GROUP.WORKTREE) continue;
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE && e.type !== FLOW_EVENT_TYPE.ERROR) continue;
    const message = e.message ?? '';
    // the dep-setup pipeline's per-step lifecycle (the code carries the step)
    // — a finished row pairs back into the matching open row (same step,
    // newest open first)
    const stepLifecycle = depsStepLifecycleOf(e.code);
    if (stepLifecycle != null) {
      if (stepLifecycle.phase === 'started') {
        facts.depsSteps.push({ id: e.id, step: stepLifecycle.step, startedAt: e.createdAt, finishedAt: null, durationMs: null });
      } else {
        const open = [...facts.depsSteps].reverse().find(s => s.step === stepLifecycle.step && s.finishedAt == null);
        if (open) {
          open.finishedAt = e.createdAt;
          open.durationMs = numberOrNull(e.data?.durationMs);
        }
      }
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_SETUP_STARTED) {
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.startedAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_READY) {
      facts.dir = stringOf(e.data?.worktree) ?? facts.dir;
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.reused = boolOrNull(e.data?.reused);
      facts.readyAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_CHECKOUT) {
      facts.dir = stringOf(e.data?.dir) ?? facts.dir;
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.registeredCheckout = true;
      facts.readyAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_DEPS_STARTED) {
      facts.depsStartedAt = e.createdAt;
      facts.depsPolicy = stringOf(e.data?.policy);
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_DEPS_READY) {
      const actions = e.data?.actions;
      facts.depsActions = Array.isArray(actions) ? actions.filter(a => typeof a === 'string').join('; ') : null;
      facts.depsOutcomeAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_DEPS_FAILED) {
      facts.depsOutcomeAt = e.createdAt;
      facts.depsFailure = message; // non-fatal: the run continues without deps
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_SETUP_FAILED) {
      facts.fatalFailure = message; // fatal: the node fails loudly here
    }
  }
  return facts;
};

/** Whether the node's feed carries any coded worktree-group activity at all
 *  — the shared card's self-gate (panels for nodes that never ensure a
 *  worktree render nothing; uncoded rows are not worktree facts). */
export const hasWorktreeActivity = (nodeEvents: FeedEvent[]): boolean =>
  nodeEvents.some(e => e.code != null && activityGroupOfEvent(e) === ACTIVITY_GROUP.WORKTREE);
