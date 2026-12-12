/**
 * Pure derivations for the verify panel (§2.2's presentational split): the
 * live run state — step tracker, attempt timeline, sandbox facts, agent
 * activity, terminal verdict — computed from the node snapshot and the flow's
 * event feed. The step tracker and fix budget read the durable
 * `verify_progress` artifact meta — the engine persists the fix loop's
 * fixing/health phases into it, so the tracker reads the phase directly
 * instead of inferring it from event ordering; the timeline reads the attempt
 * log / lifecycle events, the sandbox card parses the provisioning/ready
 * events.
 *
 * The feed is a 500-row ring — on very long flows the earliest run events can
 * fall out; the node snapshot's terminal status stays authoritative either way.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { ACTIVITY_GROUP, FLOW_EVENT_TYPE } from '@/constants/events';
import { FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import type { Artifact, Node } from '@/types/flow';
import {
  VERIFY_ARTIFACT_KIND,
  VERIFY_MODE,
  VERIFY_PHASE,
  VERIFY_SEVERITY,
  VERIFY_STEP,
  type VerifyMode,
} from '../constants/verify';
import type {
  AgentFinding,
  RunStep,
  SandboxFacts,
  VerifyAttemptRow,
  VerifyProgressMeta,
  VerifyVerdictInfo,
  WorktreeFacts,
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

const SANDBOX_PROVISIONING = /sandbox provisioning \(image (.+?)\)/;
const SANDBOX_READY = /sandbox ready at (\S+)/;
const SANDBOX_READY_GENERIC = /sandbox ready/;

/** The sandbox's image, container name, base URL and bring-up clock, parsed
 *  from the sandbox-group lifecycle events ("sandbox provisioning (image …)…"
 *  carries `data.container`; "sandbox ready at <url>" carries `data.baseUrl`).
 *  The provisioning → ready gap is the whole bring-up (container create +
 *  install/start + health wait — the engine does not emit the split). */
export const sandboxFactsOf = (nodeEvents: FeedEvent[]): SandboxFacts => {
  let image: string | null = null;
  let baseUrl: string | null = null;
  let container: string | null = null;
  let provisionedAt: string | null = null;
  let readyAt: string | null = null;
  for (const e of nodeEvents) {
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE) continue;
    if (e.data?.activityGroup !== ACTIVITY_GROUP.SANDBOX) continue;
    const message = e.message ?? '';
    const provisioned = SANDBOX_PROVISIONING.exec(message);
    if (provisioned) {
      image = provisioned[1];
      container = stringOf(e.data?.container) ?? container;
      provisionedAt = e.createdAt;
    }
    const ready = SANDBOX_READY.exec(message);
    if (ready) {
      baseUrl = stringOf(e.data?.baseUrl) ?? ready[1];
      readyAt = e.createdAt;
    }
  }
  return { image, baseUrl, container, provisionedAt, readyAt };
};

const hasSandboxReady = (nodeEvents: FeedEvent[]): boolean =>
  nodeEvents.some(e => e.type === FLOW_EVENT_TYPE.LIFECYCLE && SANDBOX_READY_GENERIC.test(e.message ?? ''));

// ── worktree facts ───────────────────────────────────────────────────────────

export const WORKTREE_SETUP_STARTED = /setting up worktree \(branch/;
export const WORKTREE_READY = /worktree (created|reused) at /;
export const WORKTREE_CHECKOUT = /running in the registered checkout/;
export const WORKTREE_DEPS_STARTED = /setting up worktree deps/;
export const WORKTREE_DEPS_READY = /worktree deps ready/;
export const WORKTREE_DEPS_FAILED = /worktree deps setup failed/;
export const WORKTREE_SETUP_FAILED = /worktree setup failed/;

/** The worktree ensure's observable facts, parsed from the worktree-group
 *  lifecycle events that `ensureFlowWorktree` attributes to this node — the
 *  phase that runs BEFORE the sandbox provisions (a first checkout can take
 *  minutes). Path/branch/policy prefer the events' typed data fields; the
 *  messages are the fallback. */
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
    fatalFailure: null,
    depsFailure: null,
  };
  for (const e of nodeEvents) {
    if (e.type !== FLOW_EVENT_TYPE.LIFECYCLE && e.type !== FLOW_EVENT_TYPE.ERROR) continue;
    if (e.data?.activityGroup !== ACTIVITY_GROUP.WORKTREE) continue;
    const message = e.message ?? '';
    if (WORKTREE_SETUP_STARTED.test(message)) {
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.startedAt = e.createdAt;
      continue;
    }
    const ready = WORKTREE_READY.exec(message);
    if (ready) {
      facts.dir = stringOf(e.data?.worktree) ?? facts.dir;
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.reused = ready[1] === 'reused';
      facts.readyAt = e.createdAt;
      continue;
    }
    if (WORKTREE_CHECKOUT.test(message)) {
      const checkout = /registered checkout \((.+?)\)/.exec(message);
      facts.dir = (checkout ? checkout[1] : null) ?? facts.dir;
      facts.branch = stringOf(e.data?.branch) ?? facts.branch;
      facts.registeredCheckout = true;
      facts.readyAt = e.createdAt;
      continue;
    }
    if (WORKTREE_DEPS_STARTED.test(message)) {
      facts.depsPolicy = stringOf(e.data?.policy);
      continue;
    }
    if (WORKTREE_DEPS_READY.test(message)) {
      const actions = e.data?.actions;
      facts.depsActions = Array.isArray(actions) ? actions.filter(a => typeof a === 'string').join('; ') : null;
      facts.readyAt = e.createdAt;
      continue;
    }
    if (WORKTREE_DEPS_FAILED.test(message)) {
      facts.depsFailure = message; // non-fatal: the run continues without deps
      continue;
    }
    if (WORKTREE_SETUP_FAILED.test(message)) {
      facts.fatalFailure = message; // fatal: the node fails loudly here
    }
  }
  return facts;
};

// ── attempt timeline ─────────────────────────────────────────────────────────

const ATTEMPT_EXIT = /verify command exited (-?\d+)/;
const ATTEMPT_DURATION = /\(([\d.]+)s\)/;
const ATTEMPT_TIMEOUT = /\(killed after timeout\)/;
const AGENT_RUN = /verification (started|finished)/;
const FIX_MARKER = /fix run (\d+)/i;

/** One row per verify signal, oldest first: command mode's exit logs
 *  (exit code + stdout/stderr tails), agent mode's run start/finish markers,
 *  and the typed output-contract violations. */
export const verifyAttemptsOf = (nodeEvents: FeedEvent[]): VerifyAttemptRow[] => {
  const rows: VerifyAttemptRow[] = [];
  for (const e of nodeEvents) {
    if (e.type === FLOW_EVENT_TYPE.LOG && e.data != null && ATTEMPT_EXIT.test(e.message ?? '')) {
      const exitMatch = ATTEMPT_EXIT.exec(e.message ?? '');
      const durationMatch = ATTEMPT_DURATION.exec(e.message ?? '');
      const timedOut = ATTEMPT_TIMEOUT.test(e.message ?? '');
      const exitCode = numberOrNull(e.data.exitCode) ?? (exitMatch ? Number(exitMatch[1]) : null);
      rows.push({
        id: e.id,
        index: rows.length + 1,
        kind: 'command',
        createdAt: e.createdAt,
        message: e.message ?? '',
        passed: exitCode != null && exitCode === 0 && !timedOut,
        exitCode,
        durationSec: durationMatch ? Number(durationMatch[1]) : null,
        timedOut,
        stdoutTail: stringOf(e.data.stdout_tail),
        stderrTail: stringOf(e.data.stderr_tail),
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
    if (e.type === FLOW_EVENT_TYPE.LIFECYCLE && AGENT_RUN.test(e.message ?? '')) {
      rows.push({
        id: e.id,
        index: rows.length + 1,
        kind: 'agent',
        createdAt: e.createdAt,
        message: e.message ?? '',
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

/** The fix loop's lifecycle markers ("verification failed. Fix run 1/3",
 *  "sandbox restarted for fix run 1", "sandbox healthy again after fix run 1").
 *  Serves the timeline's fix-cycle rows — the step tracker reads the durable
 *  phase instead (runStepsOf). */
export const fixRunMarkersOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  nodeEvents.filter(e => e.type === FLOW_EVENT_TYPE.LIFECYCLE && FIX_MARKER.test(e.message ?? ''));

// ── terminal verdict ─────────────────────────────────────────────────────────

/** The run's terminal verdict — null while the node is still running. */
export const verdictOf = (node: Node): VerifyVerdictInfo | null => {
  if (node.status !== FLOW_STATUS.FAILED && !isTerminalFlowStatus(node.status)) return null;
  const passed =
    node.output != null && typeof node.output.passed === 'boolean' ? node.output.passed : null;
  return { passed, watchMode: maxFixAttemptsOf(node) === 0 };
};

// ── step tracker ─────────────────────────────────────────────────────────────

/** The run's step tracker: provisioning → health → verifying → (fix) → teardown.
 *  The durable phase is the run's state — the engine persists the fix loop's
 *  fixing/health sub-phases into `verify_progress`, so the tracker reads it
 *  directly; statuses derive from the phase, the sandbox-ready marker, the
 *  attempt rows and the node's terminal status — never guessed. */
export const runStepsOf = (args: { node: Node; nodeEvents: FeedEvent[] }): RunStep[] => {
  const { node, nodeEvents } = args;
  const progress = latestProgressOf(node);
  const attempts = verifyAttemptsOf(nodeEvents);
  const budget = maxFixAttemptsOf(node);
  const fixUsed = progress?.fixes ?? 0;
  const phase = progress?.phase ?? null;

  const running = node.status === FLOW_STATUS.RUNNING;
  const terminal = node.status === FLOW_STATUS.FAILED || isTerminalFlowStatus(node.status);
  const verdict = verdictOf(node);
  const passed = verdict?.passed === true;

  // any persisted phase past provisioning means the sandbox came up — the
  // durable truth when the ready event has fallen out of the feed's ring
  const provisioned = hasSandboxReady(nodeEvents) || (phase != null && phase !== VERIFY_PHASE.PROVISIONING);
  // the fix cycle owns the run between 'fixing' (the fix run executes) and
  // 'health' (the container restarts + re-runs its health wait); the re-verify
  // afterwards reads 'verifying' again — the durable phase, not marker ordering
  const fixInFlight = running && (phase === VERIFY_PHASE.FIXING || phase === VERIFY_PHASE.HEALTH);

  const steps: RunStep[] = [
    {
      id: VERIFY_STEP.PROVISIONING,
      status: terminal ? (provisioned ? 'done' : 'failed') : provisioned ? 'done' : 'active',
    },
    {
      id: VERIFY_STEP.HEALTH,
      status: terminal ? (provisioned ? 'done' : 'failed') : provisioned ? 'done' : 'pending',
    },
    {
      id: VERIFY_STEP.VERIFYING,
      status: terminal
        ? passed
          ? 'done'
          : 'failed'
        : fixInFlight
          ? 'pending'
          : provisioned
            ? 'active'
            : 'pending',
      detail: provisioned && !terminal && !fixInFlight ? `attempt ${attempts.length + 1}` : undefined,
    },
  ];
  // watch mode (budget 0) has no fix loop — the step doesn't exist for it
  if (budget > 0) {
    steps.push({
      id: VERIFY_STEP.FIX,
      status: terminal ? (fixUsed > 0 ? 'done' : 'skipped') : fixInFlight ? 'active' : fixUsed > 0 ? 'done' : 'pending',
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

const AGENT_RUN_LIFECYCLE = /started \(agent\)| finished/;

/** The agent runs' observable activity for this node: tool calls and the
 *  verification/fix agents' run lifecycle markers. Command mode has none. */
export const agentActivityOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  nodeEvents.filter(
    e =>
      e.type === FLOW_EVENT_TYPE.TOOL ||
      (e.type === FLOW_EVENT_TYPE.LIFECYCLE && AGENT_RUN_LIFECYCLE.test(e.message ?? ''))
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

/** The newest `verify_report` artifact id — null until one exists. */
export const latestReportArtifactOf = (node: Node): Artifact | null => {
  const versions = node.artifacts.filter((a: Artifact) => a.kind === VERIFY_ARTIFACT_KIND.REPORT);
  return versions[versions.length - 1] ?? null;
};
