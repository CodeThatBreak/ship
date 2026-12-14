/** The per-step activity builders for the verify timeline: the concrete
 *  rows behind each stage (image/container/commands, health probes,
 *  attempts + tool calls, fix markers, teardown). */
import type { FeedEvent } from '@/components/chat/timeline';
import type { TimelineActivity } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { SANDBOX_HEALTH_POLL_SECONDS } from '../constants/sandbox';
import { RUN_STEP_STATUS, SANDBOX_PHASE_LABEL, SANDBOX_PHASE_ORDER } from '../constants/verify';
import type { VerifyConfigFacts } from '../types/verifyConfig';
import type { RunStepStatus, SandboxFacts, VerifyProgressMeta } from '../types/verifyRun';
import { fixRunMarkersOf } from './agentActivity';
import { clockTimeOf, formatDurationOf } from './formatVerify';

const startCommandActivityOf = (cfg: VerifyConfigFacts): TimelineActivity => {
  // the engine runs `install && run` inside `sh -lc` (dockerSandboxHost)
  if (cfg.installCommand) {
    return {
      id: 'start',
      kind: 'command',
      label: 'Install & start',
      detail: `${cfg.installCommand} && ${cfg.runCommand}`,
    };
  }
  return { id: 'start', kind: 'command', label: 'Start command', detail: cfg.runCommand };
};

export const bringUpActivitiesOf = (facts: SandboxFacts, cfg: VerifyConfigFacts): TimelineActivity[] => {
  const activities: TimelineActivity[] = [
    { id: 'image', kind: 'image', label: 'Image', detail: facts.image },
    { id: 'container', kind: 'container', label: 'Container', detail: facts.container },
    startCommandActivityOf(cfg),
  ];
  // the bring-up's sub-phases as observed (the `sandbox.*_started` codes):
  // one row per begun phase, oldest first — the last one is where the
  // bring-up is right now, so "which step is running" is always on screen
  for (const phase of SANDBOX_PHASE_ORDER) {
    const startedAt = facts.phaseStarts[phase];
    if (startedAt == null) continue;
    activities.push({
      id: `phase-${phase}`,
      kind: 'container',
      label: SANDBOX_PHASE_LABEL[phase],
      detail: clockTimeOf(startedAt),
    });
  }
  // the container's live output streams in the panel's inline Container logs
  // section (VerifyLogsSection) — one log surface, not two
  for (const failure of facts.previewFailures) {
    activities.push({
      id: failure.id,
      kind: 'error',
      label: 'Preview deploy failed',
      detail: failure.detail,
      meta: clockTimeOf(failure.createdAt),
    });
  }
  return activities;
};

const healthBudgetOf = (cfg: VerifyConfigFacts): string | null => {
  if (cfg.healthTimeoutMs == null) return null;
  return `budget ${formatDurationOf(cfg.healthTimeoutMs)}`;
};

const probeFailureActivitiesOf = (facts: SandboxFacts): TimelineActivity[] =>
  facts.probeFailures.map((f): TimelineActivity => ({
    id: f.id,
    kind: 'health',
    label: 'Probe failed',
    detail: f.detail,
    meta: clockTimeOf(f.createdAt),
  }));

const bootFailedActivityOf = (): TimelineActivity => ({
  id: 'boot-failed',
  kind: 'error',
  label: 'The container exited before the app became healthy',
});

const healthTimeoutActivityOf = (budget: string | null): TimelineActivity => ({
  id: 'health-timeout',
  kind: 'error',
  label: `No 2xx/3xx within the ${budget ?? 'health budget'} — the sandbox was torn down`,
});

const appUrlActivityOf = (baseUrl: string): TimelineActivity => ({
  id: 'app-url',
  kind: 'url',
  label: 'App live at',
  detail: baseUrl,
});

export const healthActivitiesOf = (facts: SandboxFacts, cfg: VerifyConfigFacts): TimelineActivity[] => {
  const budget = healthBudgetOf(cfg);
  const probeDetail = `${cfg.healthPath} · re-probed every ${SANDBOX_HEALTH_POLL_SECONDS}s${budget != null ? ` · ${budget}` : ''}`;
  const activities: TimelineActivity[] = [
    { id: 'probe', kind: 'health', label: 'Waiting for the app to answer', detail: probeDetail },
    ...probeFailureActivitiesOf(facts),
  ];
  if (facts.bootFailedAt != null) activities.push(bootFailedActivityOf());
  if (facts.healthTimeoutAt != null) activities.push(healthTimeoutActivityOf(budget));
  if (facts.baseUrl != null) activities.push(appUrlActivityOf(facts.baseUrl));
  return activities;
};

const hintRow = (id: string, label: string): TimelineActivity => ({ id, kind: 'info', label });

export const fixActivitiesOf = (progress: VerifyProgressMeta | null, nodeEvents: FeedEvent[]): TimelineActivity[] => [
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

export const teardownActivitiesOf = (facts: SandboxFacts, status: RunStepStatus): TimelineActivity[] => {
  if (status === RUN_STEP_STATUS.DONE) {
    return [{ id: 'removed', kind: 'container', label: 'Container removed', detail: facts.container }];
  }
  return [hintRow('teardown-hint', 'The sandbox container is destroyed when the run ends — success or failure.')];
};
