/**
 * Pure derivations for the verify run's timeline (the ActivitySteps design):
 * one step per engine phase, each with the concrete activities behind it —
 * image, container name, the exact install/start/verify commands, the health
 * target, every attempt with its tails, the agent's tool calls, the fix
 * markers. Everything comes from the node snapshot + the flow's event feed +
 * the live container-output poll (no engine changes, no new routes).
 *
 * Step statuses are `runStepsOf`'s (the tested derivation); this module only
 * adds the per-step detail on top of them.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { FLOW_EVENT_TYPE } from '@/constants/events';
import { FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import type { Node } from '@/types/flow';
import type {
  LiveLogsState,
  TimelineActivity,
  TimelineBodySection,
} from '@/components/flows/panels/components/activityRow/types/activityRow';
import { worktreeFactsOf } from '@/components/flows/panels/worktree/utils/worktreeFacts';
import { worktreeActivitiesOf, worktreeStatusOf } from '@/components/flows/panels/worktree/utils/worktreeStep';
import { SANDBOX_HEALTH_POLL_SECONDS } from '../constants/sandbox';
import {
  SANDBOX_PHASE,
  SANDBOX_PHASE_LABEL,
  VERIFY_MODE,
  VERIFY_STEP,
  VERIFY_STEP_LABEL,
  type SandboxPhase,
  type VerifyStepId,
} from '../constants/verify';
import type {
  RunStep,
  RunStepStatus,
  SandboxFacts,
  VerifyAttemptRow,
  VerifyProgressMeta,
} from '../types/verifyRun';
import type { TimelineStep } from '../types/verifyTimeline';
import {
  agentActivityOf,
  fixRunMarkersOf,
  inFlightAttemptOf,
  latestProgressOf,
  maxFixAttemptsOf,
  runStepsOf,
  sandboxFactsOf,
  verifyAttemptsOf,
  verifyModeOf,
} from './verifyRun';

export type TimelineArgs = {
  node: Node;
  nodeEvents: FeedEvent[];
  /** the live container-output poll — null when the panel is not polling */
  liveLogs: LiveLogsState | null;
};

// ── small helpers ────────────────────────────────────────────────────────────

const stringOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim().length > 0 ? value : null;

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const clockTimeOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
};

/** "3.2s" under a minute, then "1:04" — the timeline's right-aligned clock. */
export const formatDurationOf = (ms: number): string => {
  const totalSeconds = Math.max(ms, 0) / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(totalSeconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(Math.floor(totalSeconds % 60)).padStart(2, '0')}`;
};

// ── config facts (the author's declared commands + health target) ────────────

type VerifyConfigFacts = {
  installCommand: string | null;
  runCommand: string | null;
  verifyCommand: string | null;
  verifyModel: string | null;
  healthPath: string;
  healthTimeoutMs: number | null;
};

const configFactsOf = (node: Node): VerifyConfigFacts => {
  const cfg = (node.config ?? {}) as Record<string, unknown>;
  return {
    installCommand: stringOf(cfg.install_command),
    runCommand: stringOf(cfg.run_command) ?? 'npm run dev',
    verifyCommand: stringOf(cfg.verify_command),
    verifyModel: stringOf(cfg.verify_model),
    healthPath: stringOf(cfg.health_path) ?? '/',
    healthTimeoutMs: numberOrNull(cfg.health_timeout_ms),
  };
};

// ── per-step activity builders ───────────────────────────────────────────────

const bringUpActivitiesOf = (
  facts: SandboxFacts,
  cfg: VerifyConfigFacts,
  liveLogs: LiveLogsState | null
): TimelineActivity[] => {
  const activities: TimelineActivity[] = [
    { id: 'image', kind: 'image', label: 'Image', detail: facts.image },
    { id: 'container', kind: 'container', label: 'Container', detail: facts.container },
    {
      id: 'start',
      kind: 'command',
      label: cfg.installCommand ? 'Install & start' : 'Start command',
      // the engine runs `install && run` inside `sh -lc` (dockerSandboxHost)
      detail: cfg.installCommand ? `${cfg.installCommand} && ${cfg.runCommand}` : cfg.runCommand,
    },
  ];
  // the bring-up's sub-phases as observed (the `sandbox.*_started` codes):
  // one row per begun phase, oldest first — the last one is where the
  // bring-up is right now, so "which step is running" is always on screen
  const begun = SANDBOX_PHASE_ORDER.filter(phase => facts.phaseStarts[phase] != null);
  for (const phase of begun) {
    activities.push({
      id: `phase-${phase}`,
      kind: 'container',
      label: SANDBOX_PHASE_LABEL[phase],
      detail: clockTimeOf(facts.phaseStarts[phase] as string),
    });
  }
  // the container's output streams while it is alive (provisioning + running
  // rows) — the bring-up's install/boot logs are the "what is it doing" answer.
  // Gated on the sandbox row existing: while the worktree ensure runs there is
  // no container, and a "not being polled" terminal here would read as the
  // sandbox having started.
  if (liveLogs != null && liveLogs.status != null) {
    activities.push({
      id: 'container-output',
      kind: 'terminal',
      label: 'Container output',
      detail: 'docker logs · live',
      stream: true,
    });
  }
  return activities;
};

/** The sandbox bring-up's sub-phases in engine execution order. */
const SANDBOX_PHASE_ORDER: readonly SandboxPhase[] = [
  SANDBOX_PHASE.PULL,
  SANDBOX_PHASE.INSTALL,
  SANDBOX_PHASE.CREATE,
  SANDBOX_PHASE.START,
];

const healthActivitiesOf = (facts: SandboxFacts, cfg: VerifyConfigFacts): TimelineActivity[] => {
  const budget = cfg.healthTimeoutMs != null ? `budget ${formatDurationOf(cfg.healthTimeoutMs)}` : null;
  const outcomes: TimelineActivity[] = [
    ...facts.probeFailures.map((f): TimelineActivity => ({
      id: f.id,
      kind: 'health',
      label: 'Probe failed',
      detail: f.detail,
      meta: clockTimeOf(f.createdAt),
    })),
    ...(facts.bootFailedAt != null
      ? [
          {
            id: 'boot-failed',
            kind: 'error',
            label: 'The container exited before the app became healthy',
          } satisfies TimelineActivity,
        ]
      : []),
    ...(facts.healthTimeoutAt != null
      ? [
          {
            id: 'health-timeout',
            kind: 'error',
            label: `No 2xx/3xx within the ${budget ?? 'health budget'} — the sandbox was torn down`,
          } satisfies TimelineActivity,
        ]
      : []),
  ];
  return [
    {
      id: 'probe',
      kind: 'health',
      label: 'Waiting for the app to answer',
      detail: `${cfg.healthPath} · re-probed every ${SANDBOX_HEALTH_POLL_SECONDS}s${budget ? ` · ${budget}` : ''}`,
    },
    ...outcomes,
    ...(facts.baseUrl
      ? [{ id: 'app-url', kind: 'url', label: 'App live at', detail: facts.baseUrl } satisfies TimelineActivity]
      : []),
  ];
};

const tailSectionsOf = (row: VerifyAttemptRow): TimelineBodySection[] => {
  const sections: TimelineBodySection[] = [];
  if (row.stdoutTail != null) sections.push({ title: 'stdout', content: row.stdoutTail });
  if (row.stderrTail != null) sections.push({ title: 'stderr', content: row.stderrTail, tone: 'destructive' });
  return sections;
};

const attemptActivityOf = (row: VerifyAttemptRow): TimelineActivity => {
  if (row.kind === 'contract') {
    return {
      id: row.id,
      kind: 'contract',
      label: 'Output contract violation',
      body: [{ content: row.contractViolation ?? row.message, tone: 'destructive' }],
    };
  }
  if (row.kind === 'agent') {
    return { id: row.id, kind: 'agent', label: row.message, detail: clockTimeOf(row.createdAt) };
  }
  return {
    id: row.id,
    kind: 'command',
    label: 'Verify command exited',
    detail:
      row.durationSec != null
        ? `${row.durationSec.toFixed(1)}s${row.timedOut ? ' · killed after timeout' : ''}`
        : null,
    meta: `exit ${row.exitCode ?? '?'}`,
    metaTone: row.passed === true ? 'success' : row.timedOut ? 'warning' : 'destructive',
    body: tailSectionsOf(row),
  };
};

/** The verifying step's rows: the mode's driver, the live attempt row (while
 *  the step is active — "which attempt is running" is on screen even before
 *  the first signal lands), then every attempt and (agent mode) tool call
 *  interleaved chronologically. */
const verifyingActivitiesOf = (
  node: Node,
  nodeEvents: FeedEvent[],
  attempts: VerifyAttemptRow[],
  active: boolean
): TimelineActivity[] => {
  const cfg = configFactsOf(node);
  const agentMode = verifyModeOf(node) === VERIFY_MODE.AGENT;
  const rows: TimelineActivity[] = [
    agentMode
      ? {
          id: 'verify-driver',
          kind: 'agent',
          label: 'Verification agent',
          detail: cfg.verifyModel ?? 'flow default model',
        }
      : { id: 'verify-driver', kind: 'command', label: 'Verify command', detail: cfg.verifyCommand },
  ];
  if (active) {
    rows.push(
      agentMode
        ? {
            id: 'attempt-running',
            kind: 'agent',
            label: `Attempt ${inFlightAttemptOf(nodeEvents)} running`,
            detail: 'exercising the live app',
          }
        : {
            id: 'attempt-running',
            kind: 'command',
            label: `Attempt ${inFlightAttemptOf(nodeEvents)} running`,
            detail: cfg.verifyCommand,
          }
    );
  }
  const toolRows: TimelineActivity[] = agentMode
    ? agentActivityOf(nodeEvents)
        .filter(e => e.type === FLOW_EVENT_TYPE.TOOL)
        .map(e => ({ id: e.id, kind: 'tool', label: e.message ?? 'tool call', detail: clockTimeOf(e.createdAt) }))
    : [];
  const signals = [...attempts.map(attemptActivityOf), ...toolRows];
  // chronological by the events' createdAt (activities carry no raw iso —
  // look it back up from the source rows)
  const createdOf = new Map<string, string>();
  for (const e of nodeEvents) createdOf.set(e.id, e.createdAt);
  signals.sort((a, b) => (createdOf.get(a.id) ?? '').localeCompare(createdOf.get(b.id) ?? ''));
  return [...rows, ...signals];
};

const hintRow = (id: string, label: string): TimelineActivity => ({ id, kind: 'info', label });

const fixActivitiesOf = (progress: VerifyProgressMeta | null, nodeEvents: FeedEvent[]): TimelineActivity[] => [
  {
    id: 'fix-budget',
    kind: 'fix',
    label: 'Fix budget',
    detail: `${progress?.fixes ?? 0} spent`,
  },
  ...fixRunMarkersOf(nodeEvents).map((e): TimelineActivity => ({
    id: e.id,
    kind: 'fix',
    label: e.message ?? 'fix run',
    detail: clockTimeOf(e.createdAt),
  })),
];

const teardownActivitiesOf = (facts: SandboxFacts, status: RunStepStatus): TimelineActivity[] =>
  status === 'done'
    ? [{ id: 'removed', kind: 'container', label: 'Container removed', detail: facts.container }]
    : [hintRow('teardown-hint', 'The sandbox container is destroyed when the run ends — success or failure.')];

// ── the worktree step (the phase before the sandbox provisions) ──────────────

const worktreeStepOf = (node: Node, nodeEvents: FeedEvent[]): TimelineStep => {
  const facts = worktreeFactsOf(nodeEvents);
  const running = node.status === FLOW_STATUS.RUNNING;
  const terminal = node.status === FLOW_STATUS.FAILED || isTerminalFlowStatus(node.status);
  // the sandbox has begun provisioning ⇒ the worktree settled, whatever the
  // 500-row ring kept of its own events (the engine ensures it strictly first)
  const sandbox = sandboxFactsOf(nodeEvents);
  const settled = sandbox.provisionedAt != null || Object.keys(sandbox.phaseStarts).length > 0;
  const status = worktreeStatusOf(facts, running, terminal, settled);
  // the ensure's measured span: the binding (created/reused) through the
  // deps pass's outcome when one ran — "Worktree setup" done means deps too
  const endIso = facts.depsOutcomeAt ?? facts.readyAt;
  return {
    id: VERIFY_STEP.WORKTREE,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.WORKTREE],
    status,
    durationMs:
      facts.startedAt != null && endIso != null
        ? new Date(endIso).getTime() - new Date(facts.startedAt).getTime()
        : null,
    liveDurationSince: status === 'active' ? facts.startedAt : null,
    activities: worktreeActivitiesOf(nodeEvents, { terminal }),
  };
};

// ── the timeline ─────────────────────────────────────────────────────────────

const statusesOf = (steps: RunStep[]): Map<VerifyStepId, RunStepStatus> =>
  new Map(steps.map(s => [s.id, s.status]));

/** The run's full timeline model. `liveLogs` non-null means the panel is
 *  polling the sandbox snapshot — the bring-up step then carries the live
 *  container-output row. */
export const timelineStepsOf = ({ node, nodeEvents, liveLogs }: TimelineArgs): TimelineStep[] => {
  const statuses = statusesOf(runStepsOf({ node, nodeEvents }));
  const facts = sandboxFactsOf(nodeEvents);
  const attempts = verifyAttemptsOf(nodeEvents);
  const progress = latestProgressOf(node);
  const budget = maxFixAttemptsOf(node);
  const cfg = configFactsOf(node);

  const provisioningStatus = statuses.get(VERIFY_STEP.PROVISIONING) ?? 'pending';
  const verifyStep: TimelineStep = {
    id: VERIFY_STEP.PROVISIONING,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.PROVISIONING],
    status: provisioningStatus,
    // the provisioning → ready gap is the whole bring-up (container create +
    // install/start + the health wait — the engine does not emit the split)
    durationMs:
      facts.provisionedAt != null && facts.readyAt != null
        ? new Date(facts.readyAt).getTime() - new Date(facts.provisionedAt).getTime()
        : null,
    liveDurationSince: provisioningStatus === 'active' ? facts.provisionedAt : null,
    activities: bringUpActivitiesOf(facts, cfg, liveLogs),
  };

  const verifyingStatus = statuses.get(VERIFY_STEP.VERIFYING) ?? 'pending';
  const verifying: TimelineStep = {
    id: VERIFY_STEP.VERIFYING,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.VERIFYING],
    status: verifyingStatus,
    activities: verifyingActivitiesOf(node, nodeEvents, attempts, verifyingStatus === 'active'),
  };

  const steps: TimelineStep[] = [
    worktreeStepOf(node, nodeEvents),
    verifyStep,
    {
      id: VERIFY_STEP.HEALTH,
      title: VERIFY_STEP_LABEL[VERIFY_STEP.HEALTH],
      status: statuses.get(VERIFY_STEP.HEALTH) ?? 'pending',
      // the health wait is inside the bring-up gap — a second clock would
      // imply a split the events do not carry
      activities: healthActivitiesOf(facts, cfg),
    },
    verifying,
  ];

  if (budget > 0) {
    const fixStatus = statuses.get(VERIFY_STEP.FIX) ?? 'pending';
    steps.push({
      id: VERIFY_STEP.FIX,
      title: VERIFY_STEP_LABEL[VERIFY_STEP.FIX],
      status: fixStatus,
      activities: fixActivitiesOf(progress, nodeEvents),
    });
  }

  const teardownStatus = statuses.get(VERIFY_STEP.TEARDOWN) ?? 'pending';
  steps.push({
    id: VERIFY_STEP.TEARDOWN,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.TEARDOWN],
    status: teardownStatus,
    activities: teardownActivitiesOf(facts, teardownStatus),
  });
  return steps;
};

