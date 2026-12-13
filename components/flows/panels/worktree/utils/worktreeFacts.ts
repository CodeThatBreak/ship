/**
 * The worktree ensure's observable facts, read from the flow's event feed
 * (client-safe): one row per worktree-group signal. Coded rows classify by
 * their `worktree.*` code (docs/plans/event-codes-plan.md) and take the values
 * from named `data` keys (`branch`, `worktree`, `reused`, `dir`, `policy`,
 * `actions`); pre-code rows (`code == null`) fall back to the message regexes.
 *
 * Promoted from the verify panel (§2.4) — every worktree-running panel renders
 * the same facts.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE, type ActivityGroup } from '@/constants/events';
import { isDepsStepKey } from '../constants/depsSteps';
import type { WorktreeFacts } from '../types/worktreeFacts';

const stringOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const boolOrNull = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

const ACTIVITY_GROUP_VALUES: ReadonlySet<string> = new Set(Object.values(ACTIVITY_GROUP));

/** Column-first activity-group read (docs/plans/event-codes-plan.md): the
 *  `activityGroup` column validated against `ACTIVITY_GROUP`; pre-code rows
 *  (`code == null`) fall back to the stamped `data.activityGroup` key, also
 *  validated. Returns undefined when neither carries a known group. */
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

// legacy: pre-code rows only
export const WORKTREE_SETUP_STARTED = /setting up worktree \(branch/;
// legacy: pre-code rows only
export const WORKTREE_READY = /worktree (created|reused) at /;
// legacy: pre-code rows only
export const WORKTREE_CHECKOUT = /running in the registered checkout/;
// legacy: pre-code rows only
export const WORKTREE_DEPS_STARTED = /setting up worktree deps/;
// legacy: pre-code rows only
export const WORKTREE_DEPS_READY = /worktree deps ready/;
// legacy: pre-code rows only
export const WORKTREE_DEPS_FAILED = /worktree deps setup failed/;
// legacy: pre-code rows only
export const WORKTREE_SETUP_FAILED = /worktree setup failed/;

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
  for (const e of nodeEvents) {
    if (activityGroupOfEvent(e) !== ACTIVITY_GROUP.WORKTREE) continue;
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE && e.type !== FLOW_EVENT_TYPE.ERROR) continue;
    const message = e.message ?? '';
    // the dep-setup pipeline's per-step lifecycle (code rows carry the closed
    // step key in data.step) — a finished row pairs back into the matching
    // open row (same step, newest open first)
    if (e.code === EVENT_CODE.WORKTREE_DEPS_STEP_STARTED || e.code === EVENT_CODE.WORKTREE_DEPS_STEP_FINISHED) {
      const stepKey = stringOf(e.data?.step);
      if (stepKey != null && isDepsStepKey(stepKey)) {
        if (e.code === EVENT_CODE.WORKTREE_DEPS_STEP_STARTED) {
          facts.depsSteps.push({ id: e.id, step: stepKey, startedAt: e.createdAt, finishedAt: null, durationMs: null });
        } else {
          const open = [...facts.depsSteps].reverse().find(s => s.step === stepKey && s.finishedAt == null);
          if (open) {
            open.finishedAt = e.createdAt;
            open.durationMs = numberOrNull(e.data?.durationMs);
          }
        }
      }
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_SETUP_STARTED ||
      (e.code == null && WORKTREE_SETUP_STARTED.test(message))
    ) {
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.startedAt = e.createdAt;
      continue;
    }
    const readyMatch = e.code == null ? WORKTREE_READY.exec(message) : null;
    if (e.code === EVENT_CODE.WORKTREE_READY || readyMatch) {
      facts.dir = stringOf(e.data?.worktree) ?? facts.dir;
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.reused = readyMatch != null ? readyMatch[1] === 'reused' : boolOrNull(e.data?.reused);
      facts.readyAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.WORKTREE_CHECKOUT || (e.code == null && WORKTREE_CHECKOUT.test(message))) {
      const checkout = e.code == null ? /registered checkout \((.+?)\)/.exec(message) : null;
      facts.dir =
        e.code == null ? ((checkout ? checkout[1] : null) ?? facts.dir) : (stringOf(e.data?.dir) ?? facts.dir);
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.registeredCheckout = true;
      facts.readyAt = e.createdAt;
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_DEPS_STARTED ||
      (e.code == null && WORKTREE_DEPS_STARTED.test(message))
    ) {
      facts.depsStartedAt = e.createdAt;
      facts.depsPolicy = stringOf(e.data?.policy);
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_DEPS_READY ||
      (e.code == null && WORKTREE_DEPS_READY.test(message))
    ) {
      const actions = e.data?.actions;
      facts.depsActions = Array.isArray(actions) ? actions.filter(a => typeof a === 'string').join('; ') : null;
      facts.depsOutcomeAt = e.createdAt;
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_DEPS_FAILED ||
      (e.code == null && WORKTREE_DEPS_FAILED.test(message))
    ) {
      facts.depsOutcomeAt = e.createdAt;
      facts.depsFailure = message; // non-fatal: the run continues without deps
      continue;
    }
    if (
      e.code === EVENT_CODE.WORKTREE_SETUP_FAILED ||
      (e.code == null && WORKTREE_SETUP_FAILED.test(message))
    ) {
      facts.fatalFailure = message; // fatal: the node fails loudly here
    }
  }
  return facts;
};

/** Whether the node's feed carries any worktree-group activity at all — the
 *  shared card's self-gate (panels for nodes that never ensure a worktree
 *  render nothing). */
export const hasWorktreeActivity = (nodeEvents: FeedEvent[]): boolean =>
  nodeEvents.some(e => activityGroupOfEvent(e) === ACTIVITY_GROUP.WORKTREE);
