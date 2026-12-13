import { describe, expect, it } from 'vitest';
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import type { Node } from '@/types/flow';
import { VERIFY_STEP } from '@/components/flows/panels/views/components/verifyView/constants/verify';
import {
  formatDurationOf,
  timelineStepsOf,
} from '@/components/flows/panels/views/components/verifyView/utils/verifyTimeline';
import type { LiveLogsState } from '@/components/flows/panels/components/activityRow/types/activityRow';

const ev = (
  id: string,
  type: string,
  message: string,
  data: Record<string, unknown> | null,
  createdAt: string,
  columns: { code?: string; activityGroup?: string } = {},
): FeedEvent => ({
  id,
  flowId: 'flw_1',
  nodeId: 'node_1',
  type,
  message,
  data,
  createdAt,
  ...(columns.code != null ? { code: columns.code } : null),
  ...(columns.activityGroup != null ? { activityGroup: columns.activityGroup } : null),
});

/** A coded worktree row: `code` column + activity group on the column (the
 *  post-migration shape — facts in named `data` keys, no data.activityGroup). */
const wtCoded = (
  id: string,
  code: string,
  message: string,
  createdAt: string,
  data: Record<string, unknown> = {},
): FeedEvent => ev(id, 'lifecycle', message, data, createdAt, { code, activityGroup: 'worktree' });

const node = (overrides: Partial<Node> = {}): Node => ({
  id: 'node_1',
  nodeKey: 'verify_1',
  type: 'verify',
  status: 'running',
  artifacts: [],
  ...overrides,
});

const lifecycle = (id: string, message: string, createdAt: string, data: Record<string, unknown> = {}) =>
  ev(id, 'lifecycle', message, { ...data, activityGroup: 'sandbox' }, createdAt);

const LIVE_LOGS: LiveLogsState = { content: 'installing…\nready.', failed: false, status: 'provisioning' };

describe('formatDurationOf', () => {
  it('shows sub-minute durations in seconds and longer ones as m:ss', () => {
    expect(formatDurationOf(3200)).toBe('3.2s');
    expect(formatDurationOf(59_400)).toBe('59s');
    expect(formatDurationOf(64_000)).toBe('1:04');
  });
});

describe('timelineStepsOf — the worktree stage (the phase before provisioning)', () => {
  const wtEvent = (
    id: string,
    type: string,
    code: string,
    message: string,
    createdAt: string,
    data: Record<string, unknown> = {}
  ) => ev(id, type, message, data, createdAt, { code, activityGroup: 'worktree' });

  it('a fresh running run shows the worktree ensure active with its live clock', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        wtEvent('e1', 'lifecycle', EVENT_CODE.WORKTREE_SETUP_STARTED, 'Verify: setting up worktree (branch feat/a)…', '2026-01-01T00:00:00.000Z', { branch: 'feat/a' }),
      ],
      liveLogs: null,
    });
    const worktree = steps.find(s => s.id === VERIFY_STEP.WORKTREE);
    expect(worktree?.status).toBe('active');
    expect(worktree?.activities[0]).toMatchObject({ kind: 'worktree', label: 'Setting up worktree', detail: 'feat/a' });
    expect(worktree?.liveDurationSince).toBe('2026-01-01T00:00:00.000Z');
  });

  it('a ready worktree lists created/reused, the dep-setup log stream and the deps outcome', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        wtEvent('e1', 'lifecycle', EVENT_CODE.WORKTREE_SETUP_STARTED, 'Verify: setting up worktree (branch feat/a)…', '2026-01-01T00:00:00.000Z', { branch: 'feat/a' }),
        wtEvent('e2', 'lifecycle', EVENT_CODE.WORKTREE_READY, 'Verify: worktree created at /wt/flow (branch feat/a off main)', '2026-01-01T00:00:08.000Z', { worktree: '/wt/flow', reused: false }),
        wtEvent('e3', 'lifecycle', EVENT_CODE.WORKTREE_DEPS_STARTED, 'Verify: setting up worktree deps (lockfile pnpm-lock.yaml)…', '2026-01-01T00:00:09.000Z', { policy: 'lockfile pnpm-lock.yaml' }),
        ev('e4', 'log', 'Packages: +412', {}, '2026-01-01T00:00:11.000Z', { activityGroup: 'worktree' }),
        wtEvent('e5', 'lifecycle', EVENT_CODE.WORKTREE_DEPS_READY, 'Verify: worktree deps ready: pnpm install', '2026-01-01T00:00:15.000Z', { actions: ['pnpm install'] }),
      ],
      liveLogs: null,
    });
    const worktree = steps.find(s => s.id === VERIFY_STEP.WORKTREE);
    expect(worktree?.status).toBe('done');
    expect(worktree?.durationMs).toBe(15_000); // setup start → deps ready
    // the paired markers collapsed in place: the ready marker closed the
    // setup row (label + dir), the deps outcome closed the deps row; the
    // uncoded 'Packages: +412' log row (e4) is filtered out
    expect(worktree?.activities.map(a => [a.kind, a.label, a.detail ?? null])).toEqual([
      ['worktree', 'Worktree created', '/wt/flow'],
      ['deps', 'Deps ready', 'pnpm install'],
    ]);
    const depsRow = worktree?.activities.find(a => a.kind === 'deps');
    expect(depsRow?.meta).toBe('6.0s'); // the pass's span (00:09 → 00:15)
  });

  it('a non-fatal deps failure keeps the step done but shows the error row', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        wtEvent('e1', 'lifecycle', EVENT_CODE.WORKTREE_READY, 'Verify: worktree created at /wt/flow (branch feat/a off main)', 't1', { worktree: '/wt/flow', reused: false }),
        wtEvent('e2', 'error', EVENT_CODE.WORKTREE_DEPS_FAILED, 'Verify: worktree deps setup failed: pnpm install exited 1', 't2', {}),
      ],
      liveLogs: null,
    });
    const worktree = steps.find(s => s.id === VERIFY_STEP.WORKTREE);
    expect(worktree?.status).toBe('done');
    expect(worktree?.activities.at(-1)).toMatchObject({ kind: 'error' });
  });

  it('a fatal worktree failure fails the step (the node fails loudly with it)', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'failed' }),
      nodeEvents: [
        wtEvent('e1', 'lifecycle', EVENT_CODE.WORKTREE_SETUP_STARTED, 'Verify: setting up worktree (branch feat/a)…', 't1', {}),
        wtEvent('e2', 'error', EVENT_CODE.WORKTREE_SETUP_FAILED, 'Verify: worktree setup failed (git worktree add timed out)', 't2', {}),
      ],
      liveLogs: null,
    });
    expect(steps.find(s => s.id === VERIFY_STEP.WORKTREE)?.status).toBe('failed');
  });

  it('a worktree-disabled repo shows the registered-checkout binding', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        wtEvent('e1', 'lifecycle', EVENT_CODE.WORKTREE_CHECKOUT, 'Verify: running in the registered checkout (/repo). Worktrees disabled', 't1', { branch: 'main', dir: '/repo' }),
      ],
      liveLogs: null,
    });
    const worktree = steps.find(s => s.id === VERIFY_STEP.WORKTREE);
    expect(worktree?.status).toBe('done');
    expect(worktree?.activities[0]).toMatchObject({ label: 'Running in the registered checkout', detail: '/repo' });
  });

  it('classifies coded worktree rows by code and reads reused from the row\u2019s own data.reused', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        wtCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'anything at all', '2026-01-01T00:00:00.000Z', { branch: 'feat/a' }),
        wtCoded('e2', EVENT_CODE.WORKTREE_READY, 'a completely different message', '2026-01-01T00:00:08.000Z', {
          worktree: '/wt/flow',
          reused: true,
        }),
      ],
      liveLogs: null,
    });
    const worktree = steps.find(s => s.id === VERIFY_STEP.WORKTREE);
    expect(worktree?.status).toBe('done');
    // the ready marker closed the setup row in place — one binding row, not two
    expect(worktree?.activities).toHaveLength(1);
    expect(worktree?.activities[0]).toMatchObject({ kind: 'worktree', label: 'Worktree reused', detail: '/wt/flow' });
  });

  it('labels a coded created worktree from data.reused = false', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        wtCoded('e1', EVENT_CODE.WORKTREE_READY, 'unrelated words', 't1', { worktree: '/wt/flow', reused: false }),
      ],
      liveLogs: null,
    });
    expect(steps.find(s => s.id === VERIFY_STEP.WORKTREE)?.activities[0]).toMatchObject({
      kind: 'worktree',
      label: 'Worktree created',
      detail: '/wt/flow',
    });
  });

  it('the worktree stage is the timeline\u2019s first step', () => {
    const steps = timelineStepsOf({ node: node({ status: 'running' }), nodeEvents: [], liveLogs: null });
    expect(steps[0]?.id).toBe(VERIFY_STEP.WORKTREE);
    expect(steps[1]?.id).toBe(VERIFY_STEP.PROVISIONING);
  });
});

describe('timelineStepsOf — the sandbox-up stage (the former blind spot)', () => {
  it('surfaces the image, container name and the exact start commands', () => {
    const steps = timelineStepsOf({
      node: node({
        status: 'running',
        config: { install_command: 'npm ci', run_command: 'npm run dev', image: 'node:22' },
      }),
      nodeEvents: [lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', 't1', { container: 'devflow-sbx-abc' })],
      liveLogs: LIVE_LOGS,
    });
    const bringUp = steps.find(s => s.id === VERIFY_STEP.PROVISIONING);
    expect(bringUp?.status).toBe('active');
    expect(bringUp?.activities).toEqual([
      expect.objectContaining({ kind: 'image', label: 'Image', detail: 'node:22' }),
      expect.objectContaining({ kind: 'container', label: 'Container', detail: 'devflow-sbx-abc' }),
      expect.objectContaining({ kind: 'command', label: 'Install & start', detail: 'npm ci && npm run dev' }),
      expect.objectContaining({ kind: 'terminal', label: 'Container output', stream: true }),
    ]);
    expect(bringUp?.liveDurationSince).toBe('t1');
  });

  it('omits the install segment and the live row when not polling', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running', config: { run_command: 'npm start' } }),
      nodeEvents: [lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', 't1', {})],
      liveLogs: null,
    });
    const activities = steps.find(s => s.id === VERIFY_STEP.PROVISIONING)?.activities ?? [];
    expect(activities.some(a => a.stream)).toBe(false);
    const startRow = activities.find(a => a.id === 'start');
    expect(startRow).toMatchObject({ label: 'Start command', detail: 'npm start' });
  });

  it('measures the bring-up clock from the provisioning → ready gap', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [
        lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', '2026-01-01T00:00:00.000Z', {}),
        lifecycle('e2', 'Verify: sandbox ready at http://127.0.0.1:1', '2026-01-01T00:00:12.000Z', {}),
      ],
      liveLogs: null,
    });
    const bringUp = steps.find(s => s.id === VERIFY_STEP.PROVISIONING);
    expect(bringUp?.durationMs).toBe(12_000);
    expect(bringUp?.liveDurationSince).toBeNull();
  });
});

describe('timelineStepsOf — the health stage', () => {
  it('shows the health target, the probe cadence and the live app URL', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running', config: { health_path: '/healthz', health_timeout_ms: 120_000 } }),
      nodeEvents: [lifecycle('e2', 'Verify: sandbox ready at http://127.0.0.1:1', 't2', { baseUrl: 'http://127.0.0.1:1' })],
      liveLogs: null,
    });
    const health = steps.find(s => s.id === VERIFY_STEP.HEALTH);
    expect(health?.status).toBe('done');
    expect(health?.activities).toEqual([
      expect.objectContaining({
        kind: 'health',
        label: 'Waiting for the app to answer',
        detail: '/healthz · re-probed every 2s · budget 2:00',
      }),
      expect.objectContaining({ kind: 'url', label: 'App live at', detail: 'http://127.0.0.1:1' }),
    ]);
  });
});

describe('timelineStepsOf — the verifying stage', () => {
  it('renders command attempts chronologically with exit meta and tails', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running', config: { verify_command: 'npm test', max_fix_attempts: 3 } }),
      nodeEvents: [
        lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', '2026-01-01T00:00:10.000Z', {}),
        ev('e2', 'log', 'Verify: verify command exited 1 (2.0s)', { exitCode: 1, stdout_tail: 'out', stderr_tail: 'err' }, '2026-01-01T00:00:12.000Z'),
      ],
      liveLogs: null,
    });
    const verifying = steps.find(s => s.id === VERIFY_STEP.VERIFYING);
    expect(verifying?.status).toBe('active');
    expect(verifying?.activities[0]).toMatchObject({ kind: 'command', label: 'Verify command', detail: 'npm test' });
    // the live attempt row rides the step while it runs (attempt 2 — the
    // failed first attempt is already on record)
    expect(verifying?.activities[1]).toMatchObject({ kind: 'command', label: 'Attempt 2 running' });
    const attempt = verifying?.activities[2];
    expect(attempt).toMatchObject({
      kind: 'command',
      label: 'Verify command exited',
      meta: 'exit 1',
      metaTone: 'destructive',
    });
    expect(attempt?.body).toEqual([
      { title: 'stdout', content: 'out' },
      { title: 'stderr', content: 'err', tone: 'destructive' },
    ]);
  });

  it('agent mode interleaves tool calls with the attempt markers', () => {
    const steps = timelineStepsOf({
      node: node({
        status: 'running',
        config: { verify_mode: 'agent', verify_model: 'glm-5' },
      }),
      nodeEvents: [
        lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', '2026-01-01T00:00:10.000Z', {}),
        lifecycle('e2', 'Verify verification started (agent)', '2026-01-01T00:00:11.000Z', {}),
        ev('e3', 'tool', 'sandbox_http GET /api/items', { status: 'finished' }, '2026-01-01T00:00:12.000Z'),
      ],
      liveLogs: null,
    });
    const verifying = steps.find(s => s.id === VERIFY_STEP.VERIFYING);
    expect(verifying?.activities[0]).toMatchObject({ kind: 'agent', label: 'Verification agent', detail: 'glm-5' });
    expect(verifying?.activities[1]).toMatchObject({ kind: 'agent', label: 'Attempt 1 running' });
    expect(verifying?.activities.slice(2).map(a => a.id)).toEqual(['e2', 'e3']);
  });

  it('a live verifying run with no signals yet shows the live attempt row — never a bare step', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running', config: {} }),
      nodeEvents: [lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', 't1', {})],
      liveLogs: null,
    });
    const verifying = steps.find(s => s.id === VERIFY_STEP.VERIFYING);
    expect(verifying?.activities.at(-1)).toMatchObject({ kind: 'command', label: 'Attempt 1 running' });
  });
});

describe('timelineStepsOf — the fix and teardown stages', () => {
  it('watch mode has no fix stage; teardown hints while pending', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [],
      liveLogs: null,
    });
    expect(steps.some(s => s.id === VERIFY_STEP.FIX)).toBe(false);
    const teardown = steps.find(s => s.id === VERIFY_STEP.TEARDOWN);
    expect(teardown?.status).toBe('pending');
    expect(teardown?.activities[0]).toMatchObject({ kind: 'info' });
  });

  it('the fix stage lists the budget and every fix-run marker', () => {
    const steps = timelineStepsOf({
      node: node({
        status: 'running',
        config: { max_fix_attempts: 3 },
        artifacts: [
          {
            id: 'art_1',
            kind: 'verify_progress',
            version: 1,
            status: 'draft',
            createdAt: '2026-01-01T00:00:00.000Z',
            meta: { phase: 'verifying', deadlineAt: 999, fixes: 1 },
          },
        ],
      }),
      nodeEvents: [
        lifecycle('e1', 'Verify: verification failed. Fix run 1/3', 't1', { attempt: 1 }),
        lifecycle('e2', 'Verify: sandbox restarted for fix run 1', 't2', { attempt: 1 }),
      ],
      liveLogs: null,
    });
    const fix = steps.find(s => s.id === VERIFY_STEP.FIX);
    expect(fix?.activities[0]).toMatchObject({ label: 'Fix budget', detail: '1 spent' });
    expect(fix?.activities.slice(1).map(a => a.label)).toEqual([
      'Verify: verification failed. Fix run 1/3',
      'Verify: sandbox restarted for fix run 1',
    ]);
  });

  it('a terminal run reports the teardown done with the container name', () => {
    const steps = timelineStepsOf({
      node: node({ status: 'done', output: { passed: true } }),
      nodeEvents: [lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', 't1', {})],
      liveLogs: null,
    });
    const teardown = steps.find(s => s.id === VERIFY_STEP.TEARDOWN);
    expect(teardown?.status).toBe('done');
    expect(teardown?.activities[0]).toMatchObject({ label: 'Container removed' });
  });
});
