/** The sandbox's observable facts, read from the sandbox-group lifecycle
 *  events: coded rows classify by their `sandbox.*` code and take values from
 *  named `data` keys; pre-code rows (`code == null`) fall back to parsing the
 *  messages. The provisioning → ready gap is the whole bring-up. */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE } from '@/constants/events';
import { activityGroupOfEvent } from '@/components/flows/panels/worktree/utils/worktreeFacts';
import {
  SANDBOX_PROVISIONING_PATTERN,
  SANDBOX_READY_GENERIC_PATTERN,
  SANDBOX_READY_PATTERN,
} from '../constants/legacyEventPatterns';
import { SANDBOX_PHASE, type SandboxPhase } from '../constants/verify';
import type { SandboxFacts } from '../types/verifyRun';
import { messageOf, stringOf } from './eventValues';

/** The bring-up sub-phase a coded `sandbox.*_started` event names. */
const SANDBOX_PHASE_BY_CODE: Readonly<Partial<Record<string, SandboxPhase>>> = {
  [EVENT_CODE.SANDBOX_PULL_STARTED]: SANDBOX_PHASE.PULL,
  [EVENT_CODE.SANDBOX_INSTALL_STARTED]: SANDBOX_PHASE.INSTALL,
  [EVENT_CODE.SANDBOX_CREATE_STARTED]: SANDBOX_PHASE.CREATE,
  [EVENT_CODE.SANDBOX_START_STARTED]: SANDBOX_PHASE.START,
};

/** The bring-up sub-phase a pre-code begin message names. */
const SANDBOX_PHASE_BY_MESSAGE_PREFIX: ReadonlyArray<readonly [string, SandboxPhase]> = [
  ['sandbox pulling image', SANDBOX_PHASE.PULL],
  ['sandbox installing dependencies', SANDBOX_PHASE.INSTALL],
  ['sandbox creating container', SANDBOX_PHASE.CREATE],
  ['sandbox starting app', SANDBOX_PHASE.START],
];

const sandboxPhaseOfMessage = (message: string): SandboxPhase | null => {
  for (const [prefix, phase] of SANDBOX_PHASE_BY_MESSAGE_PREFIX) {
    if (message.startsWith(prefix)) return phase;
  }
  return null;
};

/** The sub-phase a `sandbox.*_started` event names (code-first; the message
 *  prefixes are the pre-code fallback). */
const sandboxPhaseOfEvent = (event: FeedEvent): SandboxPhase | null => {
  if (event.code != null) return SANDBOX_PHASE_BY_CODE[event.code] ?? null;
  return sandboxPhaseOfMessage(messageOf(event));
};

const provisionedImageOf = (event: FeedEvent, fallback: string | null): string | null => {
  if (event.code != null) return stringOf(event.data?.image) ?? fallback;
  const match = SANDBOX_PROVISIONING_PATTERN.exec(messageOf(event));
  return match?.[1] ?? fallback;
};

const readyBaseUrlOf = (event: FeedEvent, fallback: string | null): string | null => {
  const fromData = stringOf(event.data?.baseUrl);
  if (fromData != null) return fromData;
  if (event.code == null) {
    const match = SANDBOX_READY_PATTERN.exec(messageOf(event));
    if (match?.[1] != null) return match[1];
  }
  return fallback;
};

const isProvisioningEvent = (event: FeedEvent): boolean => {
  if (event.code === EVENT_CODE.SANDBOX_PROVISIONING) return true;
  if (event.code != null) return false;
  return SANDBOX_PROVISIONING_PATTERN.test(messageOf(event));
};

const isReadyEvent = (event: FeedEvent): boolean => {
  if (event.code === EVENT_CODE.SANDBOX_READY) return true;
  if (event.code != null) return false;
  return SANDBOX_READY_PATTERN.test(messageOf(event));
};

export const sandboxFactsOf = (nodeEvents: FeedEvent[]): SandboxFacts => {
  const facts: SandboxFacts = {
    image: null,
    baseUrl: null,
    container: null,
    provisionedAt: null,
    readyAt: null,
    phaseStarts: {},
    healthTimeoutAt: null,
    bootFailedAt: null,
    probeFailures: [],
    previewFailures: [],
  };
  for (const e of nodeEvents) {
    // preview failures are emitted node-scoped (no sandbox activity group) —
    // classify by code before the group gate below
    if (e.code === EVENT_CODE.VERIFY_PREVIEW_FAILED) {
      facts.previewFailures.push({ id: e.id, createdAt: e.createdAt, detail: messageOf(e) });
      continue;
    }
    if (activityGroupOfEvent(e) !== ACTIVITY_GROUP.SANDBOX) continue;
    if (isProvisioningEvent(e)) {
      facts.image = provisionedImageOf(e, facts.image);
      facts.container = stringOf(e.data?.container) ?? facts.container;
      facts.provisionedAt = e.createdAt;
    }
    if (isReadyEvent(e)) {
      facts.baseUrl = readyBaseUrlOf(e, facts.baseUrl);
      facts.readyAt = e.createdAt;
    }
    const phaseStart = sandboxPhaseOfEvent(e);
    if (phaseStart != null) facts.phaseStarts[phaseStart] = e.createdAt;
    if (e.code === EVENT_CODE.SANDBOX_HEALTH_TIMEOUT) {
      facts.healthTimeoutAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.SANDBOX_BOOT_FAILED) {
      facts.bootFailedAt = e.createdAt;
      continue;
    }
    if (e.code === EVENT_CODE.SANDBOX_HEALTH_PROBE_FAILED) {
      facts.probeFailures.push({
        id: e.id,
        createdAt: e.createdAt,
        detail: stringOf(e.data?.detail) ?? messageOf(e),
      });
    }
  }
  return facts;
};

/** Positive evidence the sandbox became ready (coded row, or the pre-code
 *  lifecycle fallback) — the step tracker's "provisioned" gate. */
export const hasSandboxReady = (nodeEvents: FeedEvent[]): boolean =>
  nodeEvents.some(e => {
    if (e.code === EVENT_CODE.SANDBOX_READY) return true;
    if (e.code != null) return false;
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE) return false;
    return SANDBOX_READY_GENERIC_PATTERN.test(messageOf(e));
  });
