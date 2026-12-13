/**
 * Pure derivations for the verify panel (§2.2's presentational split): the
 * live run state — step tracker, attempt timeline, sandbox facts, agent
 * activity, terminal verdict — computed from the node snapshot and the flow's
 * event feed. The step tracker and fix budget read the durable
 * `verify_progress` artifact meta — the engine persists the fix loop's
 * fixing/health phases into it, so the tracker reads the phase directly
 * instead of inferring it from event ordering; the timeline reads the attempt
 * log / lifecycle events, the sandbox card reads the provisioning/ready
 * events. Events carry machine-readable `code` columns
 * (docs/plans/event-codes-plan.md) — classification is code-membership first
 * and the named `data` keys carry the values; the message regexes survive
 * only as the `code == null` fallback for pre-migration rows.
 *
 * The feed is a 500-row ring — on very long flows the earliest run events can
 * fall out; the node snapshot's terminal status stays authoritative either way.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE } from '@/constants/events';
import { FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import type { Artifact, Node } from '@/types/flow';
import { activityGroupOfEvent } from '@/components/flows/panels/worktree/utils/worktreeFacts';
import {
  VERIFY_ARTIFACT_KIND,
  VERIFY_MODE,
  VERIFY_PHASE,
  VERIFY_SEVERITY,
  VERIFY_STEP,
  type SandboxPhase,
  type VerifyMode,
} from '../constants/verify';
import { SANDBOX_CPUS_DEFAULT, SANDBOX_MEMORY_MB_DEFAULT, SANDBOX_STATUS } from '../constants/sandbox';
import type {
  AgentFinding,
  DeploymentFacts,
  HealthWindow,
  RunStep,
  SandboxDeploymentSource,
  SandboxFacts,
  VerifyAttemptRow,
  VerifyProgressMeta,
  VerifyVerdictInfo,
} from '../types/verifyRun';

const stringOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** The node's own events, oldest first (the feed is merged and sorted). */
export const nodeEventsOf = (events: FeedEvent[], nodeId: string): FeedEvent[] =>
  events.filter(e => e.nodeId === nodeId);

// ── progress artifact ────────────────────────────────────────────────────────

const parseProgressMeta = (meta: unknown): VerifyProgressMeta | null => {
  if (meta == null || typeof meta !== 'object') return null;
  const m = meta as Record<string, unknown>;
  const phase = stringOf(m.phase);
  const deadlineAt = numberOrNull(m.deadlineAt);
  if (phase == null && deadlineAt == null) return null;
  return { phase, deadlineAt, fixes: numberOrNull(m.fixes) };
};

/** The run's durable progress — the newest `verify_progress` artifact's meta. */
export const latestProgressOf = (node: Node): VerifyProgressMeta | null => {
  const versions = node.artifacts.filter((a: Artifact) => a.kind === VERIFY_ARTIFACT_KIND.PROGRESS);
  const latest = versions[versions.length - 1];
  if (!latest) return null;
  return parseProgressMeta(latest.meta);
};

// ── mode + fix budget ────────────────────────────────────────────────────────

export const verifyModeOf = (node: Node): VerifyMode => {
  const raw = (node.config as Record<string, unknown> | null | undefined)?.verify_mode;
  return raw === VERIFY_MODE.AGENT ? VERIFY_MODE.AGENT : VERIFY_MODE.COMMAND;
};

/** The bounded fix budget (VerifyDefSchema: 0–5, default 0 = watch mode). */
export const maxFixAttemptsOf = (node: Node): number => {
  const raw = (node.config as Record<string, unknown> | null | undefined)?.max_fix_attempts;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return 0;
  return Math.min(raw, 5);
};

// ── sandbox facts ────────────────────────────────────────────────────────────

// legacy: pre-code rows only
const SANDBOX_PROVISIONING = /sandbox provisioning \(image (.+?)\)/;
// legacy: pre-code rows only
const SANDBOX_READY = /sandbox ready at (\S+)/;
// legacy: pre-code rows only
const SANDBOX_READY_GENERIC = /sandbox ready/;

/** The sandbox's image, container name, base URL, bring-up clock and
 *  sub-phase starts, read from the sandbox-group lifecycle events: coded rows
 *  classify by their `sandbox.*` code and take the values from named `data`
 *  keys (`image`, `container`, `baseUrl`); pre-code rows (`code == null`) fall
 *  back to parsing the messages ("sandbox provisioning (image …)…", "sandbox
 *  ready at <url>"). The provisioning → ready gap is the whole bring-up
 *  (container create + install/start + health wait). */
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
  };
  for (const e of nodeEvents) {
    if (activityGroupOfEvent(e) !== ACTIVITY_GROUP.SANDBOX) continue;
    const message = e.message ?? '';
    const provisioned =
      e.code === EVENT_CODE.SANDBOX_PROVISIONING ||
      (e.code == null && SANDBOX_PROVISIONING.test(message));
    if (provisioned) {
      facts.image =
        e.code == null
          ? (SANDBOX_PROVISIONING.exec(message)?.[1] ?? facts.image)
          : (stringOf(e.data?.image) ?? facts.image);
      facts.container = stringOf(e.data?.container) ?? facts.container;
      facts.provisionedAt = e.createdAt;
    }
    const ready = e.code === EVENT_CODE.SANDBOX_READY || (e.code == null && SANDBOX_READY.test(message));
    if (ready) {
      facts.baseUrl =
        e.code == null
          ? (stringOf(e.data?.baseUrl) ?? SANDBOX_READY.exec(message)?.[1] ?? facts.baseUrl)
          : (stringOf(e.data?.baseUrl) ?? facts.baseUrl);
      facts.readyAt = e.createdAt;
    }
    // the bring-up sub-phase starts (code-first; the messages are the tracker's
    // own copy — "sandbox pulling image node:22…", "sandbox installing
    // dependencies…" — matched only as the pre-code fallback)
    const phaseStart: SandboxPhase | null =
      e.code === EVENT_CODE.SANDBOX_PULL_STARTED
        ? 'pull'
        : e.code === EVENT_CODE.SANDBOX_INSTALL_STARTED
          ? 'install'
          : e.code === EVENT_CODE.SANDBOX_CREATE_STARTED
            ? 'create'
            : e.code === EVENT_CODE.SANDBOX_START_STARTED
              ? 'start'
              : (e.code == null ? sandboxPhaseOfMessage(message) : null);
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
        detail: stringOf(e.data?.detail) ?? message,
      });
    }
  }
  return facts;
};

/** The provisioning sub-phase a pre-code begin message names. */
const sandboxPhaseOfMessage = (message: string): SandboxPhase | null => {
  if (message.startsWith('sandbox pulling image')) return 'pull';
  if (message.startsWith('sandbox installing dependencies')) return 'install';
  if (message.startsWith('sandbox creating container')) return 'create';
  if (message.startsWith('sandbox starting app')) return 'start';
  return null;
};

const hasSandboxReady = (nodeEvents: FeedEvent[]): boolean =>
  nodeEvents.some(
    e =>
      e.code === EVENT_CODE.SANDBOX_READY ||
      (e.code == null &&
        e.type === FLOW_EVENT_TYPE.LIFECYCLE &&
        SANDBOX_READY_GENERIC.test(e.message ?? ''))
  );

// ── attempt timeline ─────────────────────────────────────────────────────────

// legacy: pre-code rows only
const ATTEMPT_EXIT = /verify command exited (-?\d+)/;
// legacy: pre-code rows only
const ATTEMPT_DURATION = /\(([\d.]+)s\)/;
// legacy: pre-code rows only
const ATTEMPT_TIMEOUT = /\(killed after timeout\)/;
// legacy: pre-code rows only
const AGENT_RUN = /verification (started|finished)/;
// legacy: pre-code rows only
const FIX_MARKER = /fix run (\d+)/i;

/** One row per verify signal, oldest first: command mode's exit logs
 *  (exit code + stdout/stderr tails, read from the named `data` keys on
 *  coded rows — `exitCode`, `durationMs`, `timedOut`), agent mode's run
 *  start/finish markers (the fix run shares the same `agent_run.*` codes —
 *  its started/finished gain rows too), and the typed output-contract
 *  violations. Pre-code rows (`code == null`) fall back to the message
 *  regexes. */
export const verifyAttemptsOf = (nodeEvents: FeedEvent[]): VerifyAttemptRow[] => {
  const rows: VerifyAttemptRow[] = [];
  for (const e of nodeEvents) {
    const message = e.message ?? '';
    const commandAttempt =
      e.code === EVENT_CODE.VERIFY_ATTEMPT_FINISHED ||
      (e.code == null && e.type === FLOW_EVENT_TYPE.LOG && e.data != null && ATTEMPT_EXIT.test(message));
    if (commandAttempt) {
      const fallback = e.code == null;
      const exitMatch = fallback ? ATTEMPT_EXIT.exec(message) : null;
      const durationMatch = fallback ? ATTEMPT_DURATION.exec(message) : null;
      const timedOut = fallback ? ATTEMPT_TIMEOUT.test(message) : e.data?.timedOut === true;
      const exitCode = fallback
        ? (numberOrNull(e.data?.exitCode) ?? (exitMatch ? Number(exitMatch[1]) : null))
        : numberOrNull(e.data?.exitCode);
      rows.push({
        id: e.id,
        index: rows.length + 1,
        kind: 'command',
        createdAt: e.createdAt,
        message,
        passed: exitCode != null && exitCode === 0 && !timedOut,
        exitCode,
        durationSec: fallback
          ? (durationMatch ? Number(durationMatch[1]) : null)
          : typeof e.data?.durationMs === 'number'
            ? e.data.durationMs / 1000
            : null,
        timedOut,
        stdoutTail: stringOf(e.data?.stdout_tail),
        stderrTail: stringOf(e.data?.stderr_tail),
        contractViolation: null,
      });
      continue;
    }
    if (e.type === FLOW_EVENT_TYPE.OUTPUT_CONTRACT_VIOLATION) {
      rows.push({
        id: e.id,
        index: rows.length + 1,
        kind: 'contract',
        createdAt: e.createdAt,
        message: e.message ?? 'Output contract violation',
        passed: false,
        exitCode: null,
        durationSec: null,
        timedOut: false,
        stdoutTail: null,
        stderrTail: null,
        contractViolation: e.message ?? 'The verify run violated its output contract',
      });
      continue;
    }
    const agentRun =
      e.code === EVENT_CODE.AGENT_RUN_STARTED ||
      e.code === EVENT_CODE.AGENT_RUN_FINISHED ||
      (e.code == null && e.type === FLOW_EVENT_TYPE.LIFECYCLE && AGENT_RUN.test(message));
    if (agentRun) {
      rows.push({
        id: e.id,
        index: rows.length + 1,
        kind: 'agent',
        createdAt: e.createdAt,
        message,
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
    }
  }
  return rows;
};

// legacy: pre-code rows only
const AGENT_RUN_FINISH = /verification finished/;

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
    const message = e.message ?? '';
    const finishedAttempt =
      (e.type === FLOW_EVENT_TYPE.LOG && e.data != null && ATTEMPT_EXIT.test(message)) ||
      (e.type === FLOW_EVENT_TYPE.LIFECYCLE && AGENT_RUN_FINISH.test(message));
    if (finishedAttempt) finished++;
  }
  return finished + 1;
};

const FIX_MARKER_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.VERIFY_FIX_STARTED,
  EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX,
  EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX,
]);

/** The fix loop's lifecycle markers ("verification failed. Fix run 1/3",
 *  "sandbox restarted for fix run 1", "sandbox healthy again after fix run 1").
 *  Serves the timeline's fix-cycle rows — the step tracker reads the durable
 *  phase instead (runStepsOf). Coded rows match by code; pre-code rows
 *  (`code == null`) fall back to the message regex. */
export const fixRunMarkersOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  nodeEvents.filter(
    e =>
      (e.code != null && FIX_MARKER_CODES.has(e.code)) ||
      (e.code == null && e.type === FLOW_EVENT_TYPE.LIFECYCLE && FIX_MARKER.test(e.message ?? ''))
  );

// ── run durations (docs/plans/event-codes-plan.md, "Duration derivation") ────

const AGENT_RUN_FINISH_STATUS: Readonly<Record<string, 'finished' | 'errored'>> = {
  [EVENT_CODE.AGENT_RUN_FINISHED]: 'finished',
  [EVENT_CODE.AGENT_RUN_ERRORED]: 'errored',
};

/** Pairs agent-run start/finish events by `correlationId`
 *  (docs/plans/event-codes-plan.md, "Duration derivation"). Only rows with a
 *  non-null correlationId participate — an uncorrelated event is not pairable
 *  and contributes nothing. Each `agent_run.started` pairs with the oldest
 *  sibling sharing its correlationId whose code is a finish code
 *  (`agent_run.finished` / `agent_run.errored`; the caller passes events
 *  oldest-first, as every consumer in this repo does) — a start without a
 *  finish sibling is excluded. The finish's `data.durationMs` is the duration
 *  authority (plan "Duration authority"); `createdAt` subtraction is the
 *  fallback. */
export const pairDurations = (
  events: FeedEvent[],
): Array<{ code: string; startedAt: string; durationMs: number; status: 'finished' | 'errored' }> => {
  const started = new Map<string, FeedEvent>();
  const rows: Array<{ code: string; startedAt: string; durationMs: number; status: 'finished' | 'errored' }> = [];
  for (const e of events) {
    if (e.correlationId == null) continue;
    if (e.code === EVENT_CODE.AGENT_RUN_STARTED) {
      if (!started.has(e.correlationId)) started.set(e.correlationId, e);
      continue;
    }
    const finishCode =
      e.code != null && AGENT_RUN_FINISH_STATUS[e.code] != null ? e.code : null;
    const start = started.get(e.correlationId);
    if (finishCode == null || start == null) continue;
    started.delete(e.correlationId);
    const stamped = numberOrNull(e.data?.durationMs);
    rows.push({
      code: finishCode,
      startedAt: start.createdAt,
      durationMs: stamped ?? Date.parse(e.createdAt) - Date.parse(start.createdAt),
      status: AGENT_RUN_FINISH_STATUS[finishCode],
    });
  }
  return rows;
};

// ── the health wait's live window ────────────────────────────────────────────

const HEALTH_WINDOW_OPEN_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.SANDBOX_START_STARTED,
  EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX,
]);
const HEALTH_WINDOW_CLOSE_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.SANDBOX_READY,
  EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX,
  EVENT_CODE.SANDBOX_HEALTH_TIMEOUT,
  EVENT_CODE.SANDBOX_BOOT_FAILED,
]);

/** The health wait's active window: `{ startedAt, deadlineAt }` while the app
 *  container is booting or re-probing, null otherwise. The window opens at the
 *  app-start phase (`sandbox.start_started`) or the fix loop's restart marker
 *  (`sandbox.restarted_for_fix`) — whichever fired last — and closes at the
 *  sandbox-ready / healthy-after-fix / timeout / boot-failure markers; a close
 *  at or after the open means no wait is in flight. The deadline derives from
 *  the node's `health_timeout_ms` (the same budget the engine's
 *  `awaitHealthy` enforces). Code rows only — every marker involved is
 *  post-vocabulary, so there is no pre-code fallback to guess. */
export const healthWindowOf = (nodeEvents: FeedEvent[], healthTimeoutMs: number): HealthWindow | null => {
  let openAt: string | null = null;
  let closedAt: string | null = null;
  for (const e of nodeEvents) {
    if (e.code == null) continue;
    if (HEALTH_WINDOW_OPEN_CODES.has(e.code)) openAt = e.createdAt;
    else if (HEALTH_WINDOW_CLOSE_CODES.has(e.code)) closedAt = e.createdAt;
  }
  if (openAt == null || (closedAt != null && closedAt >= openAt)) return null;
  return { startedAt: openAt, deadlineAt: Date.parse(openAt) + healthTimeoutMs };
};

// ── terminal verdict ─────────────────────────────────────────────────────────

/** The run's terminal verdict — null while the node is still running. */
export const verdictOf = (node: Node): VerifyVerdictInfo | null => {
  if (node.status !== FLOW_STATUS.FAILED && !isTerminalFlowStatus(node.status)) return null;
  const passed =
    node.output != null && typeof node.output.passed === 'boolean' ? node.output.passed : null;
  return { passed, watchMode: maxFixAttemptsOf(node) === 0 };
};

// ── step tracker ─────────────────────────────────────────────────────────────

/** The run's step tracker: worktree → provisioning → health → verifying → (fix)
 *  → teardown. The durable phase is the run's state — the engine persists the
 *  fix loop's fixing/health sub-phases into `verify_progress`, so the tracker
 *  reads it directly; statuses derive from the phase, the sandbox events and
 *  the node's terminal status — never guessed. The engine's strict sequence is
 *  worktree → sandbox → verify, so exactly one step shows the active spinner
 *  at a time.
 *
 *  The provisioning step turns 'active' only on POSITIVE sandbox evidence
 *  (a `sandbox.provisioning`/sub-phase event, or a durable phase past
 *  provisioning — the ready event may have fallen out of the feed's ring).
 *  Before that the engine is running the worktree ensure, so the worktree step
 *  is the active one — the sandbox never "starts loading" first. */
export const runStepsOf = (args: { node: Node; nodeEvents: FeedEvent[] }): RunStep[] => {
  const { node, nodeEvents } = args;
  const progress = latestProgressOf(node);
  const budget = maxFixAttemptsOf(node);
  const fixUsed = progress?.fixes ?? 0;
  const phase = progress?.phase ?? null;

  const running = node.status === FLOW_STATUS.RUNNING;
  const terminal = node.status === FLOW_STATUS.FAILED || isTerminalFlowStatus(node.status);
  const verdict = verdictOf(node);
  const passed = verdict?.passed === true;

  const sandbox = sandboxFactsOf(nodeEvents);
  // any persisted phase past provisioning means the sandbox came up — the
  // durable truth when the ready event has fallen out of the feed's ring
  const provisioned = hasSandboxReady(nodeEvents) || (phase != null && phase !== VERIFY_PHASE.PROVISIONING);
  // positive evidence the provisioning itself has begun (the provisioning
  // marker or any sub-phase begin) — the gate that keeps the worktree step
  // the only spinner while the worktree ensure runs
  const provisioningBegun =
    sandbox.provisionedAt != null || Object.keys(sandbox.phaseStarts).length > 0;
  // the worktree step settles once the sandbox has begun provisioning — the
  // ensure is strictly first, so ring-drop of its ready marker is not a failure
  const worktreeSettled = provisioningBegun || provisioned;
  // the fix cycle owns the run between 'fixing' (the fix run executes) and
  // 'health' (the container restarts + re-runs its health wait); the re-verify
  // afterwards reads 'verifying' again — the durable phase, not marker ordering
  const fixInFlight = running && phase === VERIFY_PHASE.FIXING;
  const healthRecheck = running && phase === VERIFY_PHASE.HEALTH;

  const steps: RunStep[] = [
    {
      id: VERIFY_STEP.PROVISIONING,
      status: terminal
        ? provisioned
          ? 'done'
          : worktreeSettled
            ? 'failed'
            : 'skipped' // failed before the sandbox ever began — never provisioned
        : provisioned
          ? 'done'
          : provisioningBegun
            ? 'active'
            : 'pending',
    },
    {
      id: VERIFY_STEP.HEALTH,
      status: terminal
        ? provisioned
          ? 'done'
          : 'skipped'
        : healthRecheck
          ? 'active'
          : provisioned
            ? 'done'
            : 'pending',
    },
    {
      id: VERIFY_STEP.VERIFYING,
      status: terminal
        ? passed
          ? 'done'
          : 'failed'
        : fixInFlight || healthRecheck
          ? 'pending'
          : provisioned
            ? 'active'
            : 'pending',
      detail: provisioned && !terminal && !fixInFlight && !healthRecheck ? `attempt ${inFlightAttemptOf(nodeEvents)}` : undefined,
    },
  ];
  // watch mode (budget 0) has no fix loop — the step doesn't exist for it
  if (budget > 0) {
    steps.push({
      id: VERIFY_STEP.FIX,
      status: terminal
        ? fixUsed > 0
          ? 'done'
          : 'skipped'
        : fixInFlight
          ? 'active'
          : fixUsed > 0
            ? 'done'
            : 'pending',
      detail: fixInFlight ? `fix run ${fixUsed} of ${budget}` : undefined,
    });
  }
  steps.push({
    id: VERIFY_STEP.TEARDOWN,
    status: terminal ? 'done' : running ? 'pending' : 'skipped',
    detail: terminal ? 'container removed' : undefined,
  });
  return steps;
};

// ── agent activity ───────────────────────────────────────────────────────────

// legacy: pre-code rows only
const AGENT_RUN_LIFECYCLE = /started \(agent\)| finished/;

const AGENT_ACTIVITY_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.AGENT_RUN_STARTED,
  EVENT_CODE.AGENT_RUN_FINISHED,
  EVENT_CODE.AGENT_RUN_ERRORED,
]);

/** The agent runs' observable activity for this node: tool calls and the
 *  verification/fix agents' run lifecycle markers. Coded rows classify by
 *  code alone — the fix run shares the verification run's codes, and an
 *  errored run is type `error`, so the `type` check only guards pre-code
 *  rows. Command mode has none. */
export const agentActivityOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  nodeEvents.filter(
    e =>
      e.type === FLOW_EVENT_TYPE.TOOL ||
      (e.code != null && AGENT_ACTIVITY_CODES.has(e.code)) ||
      (e.code == null &&
        e.type === FLOW_EVENT_TYPE.LIFECYCLE &&
        AGENT_RUN_LIFECYCLE.test(e.message ?? ''))
  );

// ── agent verdict artifact ───────────────────────────────────────────────────

const findingOf = (raw: unknown): AgentFinding | null => {
  if (raw == null || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  const severity = stringOf(f.severity);
  const area = stringOf(f.area);
  const description = stringOf(f.description);
  const evidence = stringOf(f.evidence);
  if (
    severity == null ||
    area == null ||
    description == null ||
    evidence == null ||
    !(severity in VERIFY_SEVERITY)
  ) {
    return null;
  }
  return { severity: severity as AgentFinding['severity'], area, description, evidence };
};

/** The agent-mode report artifact's content is the full verdict envelope
 *  { passed, summary, findings, report }; command mode's is the report JSON.
 *  Returns the summary + findings when the content parses as the envelope. */
export const parseAgentVerdictContent = (content: string): { summary: string; findings: AgentFinding[] } | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const p = parsed as Record<string, unknown>;
  const summary = stringOf(p.summary);
  if (summary == null) return null;
  const findings = Array.isArray(p.findings)
    ? p.findings.map(findingOf).filter((f): f is AgentFinding => f != null)
    : [];
  return { summary, findings };
};

/** The deployment card's facts: the allocated sandbox resolved snapshot-first
 *  (the row's persisted spec + live status — the truth once a row exists),
 *  then the run's lifecycle facts (which survive the snapshot poll being off
 *  and outlive teardown), then the node's configured facts + the engine's
 *  default limits (the pre-deploy "will deploy as" values). `sandbox` is
 *  null while the panel is not polling (pending nodes). */
export const deploymentFactsOf = (args: {
  node: Node;
  facts: SandboxFacts;
  sandbox: SandboxDeploymentSource | null;
}): DeploymentFacts => {
  const { node, facts, sandbox } = args;
  const cfg = (node.config ?? {}) as Record<string, unknown>;
  const outputBaseUrl =
    node.output != null && typeof node.output.baseUrl === 'string' ? node.output.baseUrl : null;
  const url = sandbox?.baseUrl ?? facts.baseUrl ?? outputBaseUrl;
  const deployed =
    sandbox != null && sandbox.status != null
      ? true
      : facts.provisionedAt != null || facts.baseUrl != null;
  return {
    deployed,
    // reachable only while the row says the app answered healthy — after
    // teardown the URL is history (the output's `baseUrl` at verify time)
    urlLive: sandbox?.status === SANDBOX_STATUS.RUNNING && sandbox.baseUrl != null,
    url,
    image: sandbox?.spec?.image ?? facts.image ?? stringOf(cfg.image),
    container: sandbox?.containerName ?? facts.container,
    containerPort: sandbox?.spec?.containerPort ?? numberOrNull(cfg.app_port),
    cpus: sandbox?.spec?.cpus ?? SANDBOX_CPUS_DEFAULT,
    memoryMb: sandbox?.spec?.memoryMb ?? SANDBOX_MEMORY_MB_DEFAULT,
    runCommand: stringOf(cfg.run_command) ?? 'npm run dev',
    phase: sandbox?.phase ?? null,
    startedAt: sandbox?.provisionStartedAt ?? facts.provisionedAt,
  };
};

/** The newest `verify_report` artifact id — null until one exists. */
export const latestReportArtifactOf = (node: Node): Artifact | null => {
  const versions = node.artifacts.filter((a: Artifact) => a.kind === VERIFY_ARTIFACT_KIND.REPORT);
  return versions[versions.length - 1] ?? null;
};
