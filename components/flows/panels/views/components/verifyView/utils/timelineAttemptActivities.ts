/** The verifying step's activity rows: driver, live attempt row, attempts
 *  (command/agent/contract) and agent tool calls interleaved chronologically. */
import type { FeedEvent } from '@/components/chat/timeline';
import { FLOW_EVENT_TYPE } from '@/constants/events';
import type { Node } from '@/types/flow';
import type { TimelineActivity, TimelineBodySection } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { VERIFY_ATTEMPT_KIND, VERIFY_MODE } from '../constants/verify';
import type { VerifyConfigFacts } from '../types/verifyConfig';
import type { VerifyAttemptRow } from '../types/verifyRun';
import { agentActivityOf } from './agentActivity';
import { clockTimeOf } from './formatVerify';
import { inFlightAttemptOf, verifyAttemptsOf } from './verifyAttempts';
import { configFactsOf, verifyModeOf } from './verifyConfig';

const tailSectionsOf = (row: VerifyAttemptRow): TimelineBodySection[] => {
  const sections: TimelineBodySection[] = [];
  if (row.stdoutTail != null) sections.push({ title: 'stdout', content: row.stdoutTail });
  if (row.stderrTail != null) sections.push({ title: 'stderr', content: row.stderrTail, tone: 'destructive' });
  return sections;
};

/** The exit meta's tone: passed → success, timeout → warning, else failure. */
const attemptMetaToneOf = (row: VerifyAttemptRow): 'success' | 'warning' | 'destructive' => {
  if (row.passed === true) return 'success';
  if (row.timedOut) return 'warning';
  return 'destructive';
};

const commandAttemptDetailOf = (row: VerifyAttemptRow): string | null => {
  if (row.durationSec == null) return null;
  if (row.timedOut) return `${row.durationSec.toFixed(1)}s · killed after timeout`;
  return `${row.durationSec.toFixed(1)}s`;
};

const attemptActivityOf = (row: VerifyAttemptRow): TimelineActivity => {
  if (row.kind === VERIFY_ATTEMPT_KIND.CONTRACT) {
    return {
      id: row.id,
      kind: 'contract',
      label: 'Output contract violation',
      body: [{ content: row.contractViolation ?? row.message, tone: 'destructive' }],
    };
  }
  if (row.kind === VERIFY_ATTEMPT_KIND.AGENT) {
    return { id: row.id, kind: 'agent', label: row.message, detail: clockTimeOf(row.createdAt) };
  }
  return {
    id: row.id,
    kind: 'command',
    label: 'Verify command exited',
    detail: commandAttemptDetailOf(row),
    meta: `exit ${row.exitCode ?? '?'}`,
    metaTone: attemptMetaToneOf(row),
    body: tailSectionsOf(row),
  };
};

const driverActivityOf = (node: Node, cfg: VerifyConfigFacts): TimelineActivity => {
  if (verifyModeOf(node) === VERIFY_MODE.AGENT) {
    return {
      id: 'verify-driver',
      kind: 'agent',
      label: 'Verification agent',
      detail: cfg.verifyModel ?? 'flow default model',
    };
  }
  return { id: 'verify-driver', kind: 'command', label: 'Verify command', detail: cfg.verifyCommand };
};

const attemptRunningActivityOf = (node: Node, nodeEvents: FeedEvent[], cfg: VerifyConfigFacts): TimelineActivity => {
  const label = `Attempt ${inFlightAttemptOf(nodeEvents)} running`;
  if (verifyModeOf(node) === VERIFY_MODE.AGENT) {
    return { id: 'attempt-running', kind: 'agent', label, detail: 'exercising the live app' };
  }
  return { id: 'attempt-running', kind: 'command', label, detail: cfg.verifyCommand };
};

const toolActivitiesOf = (nodeEvents: FeedEvent[]): TimelineActivity[] =>
  agentActivityOf(nodeEvents)
    .filter(e => e.type === FLOW_EVENT_TYPE.TOOL)
    .map(e => ({ id: e.id, kind: 'tool', label: e.message ?? 'tool call', detail: clockTimeOf(e.createdAt) }));

/** The verifying step's rows: the mode's driver, the live attempt row (while
 *  the step is active — "which attempt is running" is on screen even before
 *  the first signal lands), then every attempt and (agent mode) tool call
 *  interleaved chronologically. */
export const verifyingActivitiesOf = (args: {
  node: Node;
  nodeEvents: FeedEvent[];
  active: boolean;
}): TimelineActivity[] => {
  const { node, nodeEvents, active } = args;
  const cfg = configFactsOf(node);
  const rows: TimelineActivity[] = [driverActivityOf(node, cfg)];
  if (active) rows.push(attemptRunningActivityOf(node, nodeEvents, cfg));

  const attempts = verifyAttemptsOf(nodeEvents);
  const signals = [...attempts.map(attemptActivityOf)];
  if (verifyModeOf(node) === VERIFY_MODE.AGENT) signals.push(...toolActivitiesOf(nodeEvents));

  // chronological by the events' createdAt (activities carry no raw iso —
  // look it back up from the source rows)
  const createdOf = new Map<string, string>();
  for (const e of nodeEvents) createdOf.set(e.id, e.createdAt);
  signals.sort((a, b) => (createdOf.get(a.id) ?? '').localeCompare(createdOf.get(b.id) ?? ''));
  return [...rows, ...signals];
};

