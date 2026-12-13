/** The verify attempt timeline: one row per verify signal, oldest first.
 *  Command mode's exit logs, agent mode's run start/finish markers and the
 *  typed output-contract violations. Coded rows read the named `data` keys;
 *  pre-code rows fall back to the legacy message regexes. */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { FLOW_EVENT_TYPE } from '@/constants/events';
import {
  AGENT_RUN_FINISH_PATTERN,
  AGENT_RUN_PATTERN,
  ATTEMPT_DURATION_PATTERN,
  ATTEMPT_EXIT_PATTERN,
  ATTEMPT_TIMEOUT_PATTERN,
} from '../constants/legacyEventPatterns';
import { VERIFY_ATTEMPT_KIND } from '../constants/verify';
import type { VerifyAttemptRow } from '../types/verifyRun';
import { messageOf, numberOrNull, stringOf } from './eventValues';

const isCommandAttempt = (event: FeedEvent): boolean => {
  if (event.code === EVENT_CODE.VERIFY_ATTEMPT_FINISHED) return true;
  if (event.code != null) return false;
  if (event.type !== FLOW_EVENT_TYPE.LOG) return false;
  if (event.data == null) return false;
  return ATTEMPT_EXIT_PATTERN.test(messageOf(event));
};

const isAgentRun = (event: FeedEvent): boolean => {
  if (event.code === EVENT_CODE.AGENT_RUN_STARTED) return true;
  if (event.code === EVENT_CODE.AGENT_RUN_FINISHED) return true;
  if (event.code != null) return false;
  if (event.type !== FLOW_EVENT_TYPE.LIFECYCLE) return false;
  return AGENT_RUN_PATTERN.test(messageOf(event));
};

const commandExitCodeOf = (event: FeedEvent): number | null => {
  const fromData = numberOrNull(event.data?.exitCode);
  if (fromData != null) return fromData;
  if (event.code != null) return null;
  const match = ATTEMPT_EXIT_PATTERN.exec(messageOf(event));
  if (match?.[1] == null) return null;
  return Number(match[1]);
};

const commandDurationSecOf = (event: FeedEvent): number | null => {
  if (event.code != null) {
    const durationMs = numberOrNull(event.data?.durationMs);
    if (durationMs == null) return null;
    return durationMs / 1000;
  }
  const match = ATTEMPT_DURATION_PATTERN.exec(messageOf(event));
  if (match?.[1] == null) return null;
  return Number(match[1]);
};

const commandTimedOutOf = (event: FeedEvent): boolean => {
  if (event.code != null) return event.data?.timedOut === true;
  return ATTEMPT_TIMEOUT_PATTERN.test(messageOf(event));
};

const commandAttemptRowOf = (event: FeedEvent, index: number): VerifyAttemptRow => {
  const exitCode = commandExitCodeOf(event);
  const timedOut = commandTimedOutOf(event);
  let passed: boolean | null = null;
  if (exitCode != null) passed = exitCode === 0 && !timedOut;
  return {
    id: event.id,
    index,
    kind: VERIFY_ATTEMPT_KIND.COMMAND,
    createdAt: event.createdAt,
    message: messageOf(event),
    passed,
    exitCode,
    durationSec: commandDurationSecOf(event),
    timedOut,
    stdoutTail: stringOf(event.data?.stdout_tail),
    stderrTail: stringOf(event.data?.stderr_tail),
    contractViolation: null,
  };
};

const contractIssuesOf = (event: FeedEvent): string | null => {
  const raw = event.data?.issues;
  if (!Array.isArray(raw)) return null;
  const issues = raw.filter((i): i is string => typeof i === 'string' && i.length > 0);
  return issues.length > 0 ? issues.join('; ') : null;
};

const contractViolationRowOf = (event: FeedEvent, index: number): VerifyAttemptRow => ({
  id: event.id,
  index,
  kind: VERIFY_ATTEMPT_KIND.CONTRACT,
  createdAt: event.createdAt,
  message: event.message ?? 'Output contract violation',
  passed: false,
  exitCode: null,
  durationSec: null,
  timedOut: false,
  stdoutTail: null,
  stderrTail: null,
  // every issue, not only the headline message's first one
  contractViolation: contractIssuesOf(event) ?? event.message ?? 'The verify run violated its output contract',
});

const agentRunRowOf = (event: FeedEvent, index: number): VerifyAttemptRow => ({
  id: event.id,
  index,
  kind: VERIFY_ATTEMPT_KIND.AGENT,
  createdAt: event.createdAt,
  message: messageOf(event),
  // the agent attempt's verdict only lands at the terminal (or in the
  // report artifact) — the start/finish markers carry no polarity
  passed: null,
  exitCode: null,
  durationSec: null,
  timedOut: false,
  stdoutTail: null,
  stderrTail: null,
  contractViolation: null,
});

export const verifyAttemptsOf = (nodeEvents: FeedEvent[]): VerifyAttemptRow[] => {
  const rows: VerifyAttemptRow[] = [];
  for (const e of nodeEvents) {
    if (isCommandAttempt(e)) {
      rows.push(commandAttemptRowOf(e, rows.length + 1));
      continue;
    }
    if (e.type === FLOW_EVENT_TYPE.OUTPUT_CONTRACT_VIOLATION) {
      rows.push(contractViolationRowOf(e, rows.length + 1));
      continue;
    }
    if (isAgentRun(e)) rows.push(agentRunRowOf(e, rows.length + 1));
  }
  return rows;
};

/** The number of the attempt currently in flight: finished signals count,
 *  starts never do — an agent run's *started* marker is the run in flight, not
 *  a completed one, so numbering the next attempt by it would skip ahead.
 *  Coded finishes (the command attempt's exit log, the agent run's
 *  finished/errored) decide; the pre-code regexes are the fallback. */
export const inFlightAttemptOf = (nodeEvents: FeedEvent[]): number => {
  let finished = 0;
  for (const e of nodeEvents) {
    if (
      e.code === EVENT_CODE.VERIFY_ATTEMPT_FINISHED ||
      e.code === EVENT_CODE.AGENT_RUN_FINISHED ||
      e.code === EVENT_CODE.AGENT_RUN_ERRORED
    ) {
      finished++;
      continue;
    }
    if (e.code != null) continue;
    if (isFinishedLegacyAttempt(e)) finished++;
  }
  return finished + 1;
};

const isFinishedLegacyAttempt = (event: FeedEvent): boolean => {
  if (event.type === FLOW_EVENT_TYPE.LOG && event.data != null) {
    if (ATTEMPT_EXIT_PATTERN.test(messageOf(event))) return true;
  }
  if (event.type === FLOW_EVENT_TYPE.LIFECYCLE) {
    if (AGENT_RUN_FINISH_PATTERN.test(messageOf(event))) return true;
  }
  return false;
};
