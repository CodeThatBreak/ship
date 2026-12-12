import { describe, expect, it } from 'vitest';
import type { FeedEvent } from '@/components/chat/timeline';
import type { Node } from '@/types/flow';
import { VERIFY_STEP } from '@/components/flows/panels/views/components/verifyView/constants/verify';
import {
  agentActivityOf,
  fixRunMarkersOf,
  latestProgressOf,
  maxFixAttemptsOf,
  runStepsOf,
  sandboxFactsOf,
  verifyAttemptsOf,
  verifyModeOf,
  verdictOf,
  worktreeFactsOf,
} from '@/components/flows/panels/views/components/verifyView/utils/verifyRun';

const ev = (id: string, type: string, message: string, data: Record<string, unknown> | null, createdAt: string): FeedEvent => ({
  id,
  flowId: 'flw_1',
  nodeId: 'node_1',
  type,
  message,
  data,
  createdAt,
});

const node = (overrides: Partial<Node> = {}): Node => ({
  id: 'node_1',
  nodeKey: 'verify_1',
  type: 'verify',
  status: 'running',
  artifacts: [],
  ...overrides,
});

const art = (kind: string, meta: unknown, version = 1) => ({
  id: `art_${kind}_${version}`,
  kind,
  version,
  status: 'draft',
  createdAt: '2026-01-01T00:00:00.000Z',
  meta: meta as Record<string, unknown>,
});

const lifecycle = (id: string, message: string, createdAt: string, data: Record<string, unknown> = {}) =>
  ev(id, 'lifecycle', message, { ...data, activityGroup: 'sandbox' }, createdAt);

describe('latestProgressOf', () => {
  it('reads the newest verify_progress artifact meta, defensively narrowed', () => {
    const n = node({
      artifacts: [
        art('verify_progress', { phase: 'provisioning', deadlineAt: 100, fixes: 0 }, 1),
        art('verify_progress', { phase: 'verifying', deadlineAt: 200, fixes: 1 }, 2),
      ],
    });
    expect(latestProgressOf(n)).toEqual({ phase: 'verifying', deadlineAt: 200, fixes: 1 });
  });

  it('returns null without a progress artifact or a corrupt meta', () => {
    expect(latestProgressOf(node())).toBeNull();
    expect(latestProgressOf(node({ artifacts: [art('verify_progress', { phase: 3 })] }))).toBeNull();
  });
});

describe('verifyModeOf and maxFixAttemptsOf', () => {
  it('defaults to command mode and a 0 fix budget', () => {
    expect(verifyModeOf(node())).toBe('command');
    expect(maxFixAttemptsOf(node())).toBe(0);
  });

  it('reads agent mode and the bounded budget from the config snapshot', () => {
    const n = node({ config: { verify_mode: 'agent', max_fix_attempts: 3 } });
    expect(verifyModeOf(n)).toBe('agent');
    expect(maxFixAttemptsOf(n)).toBe(3);
  });

  it('clamps an out-of-range budget to the schema ceiling', () => {
    expect(maxFixAttemptsOf(node({ config: { max_fix_attempts: 99 } }))).toBe(5);
  });
});

describe('sandboxFactsOf', () => {
  it('parses image, container and baseUrl from the sandbox lifecycle events', () => {
    const facts = sandboxFactsOf([
      lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', '2026-01-01T00:00:00.000Z', { container: 'devflow-sbx-abc' }),
      lifecycle('e2', 'Verify: sandbox ready at http://127.0.0.1:41273', '2026-01-01T00:00:12.000Z', { baseUrl: 'http://127.0.0.1:41273' }),
      ev('e3', 'lifecycle', 'worktree ready', { activityGroup: 'worktree' }, 't3'),
    ]);
    expect(facts).toEqual({
      image: 'node:22',
      baseUrl: 'http://127.0.0.1:41273',
      container: 'devflow-sbx-abc',
      provisionedAt: '2026-01-01T00:00:00.000Z',
      readyAt: '2026-01-01T00:00:12.000Z',
    });
  });

  it('returns nulls when no sandbox events exist', () => {
    expect(sandboxFactsOf([])).toEqual({
      image: null,
      baseUrl: null,
      container: null,
      provisionedAt: null,
      readyAt: null,
    });
  });
});

describe('verifyAttemptsOf', () => {
  it('builds command rows from the exit logs with tails and timeout flags', () => {
    const rows = verifyAttemptsOf([
      ev('e1', 'log', 'Verify: verify command exited 1 (2.0s)', { exitCode: 1, stdout_tail: 'out', stderr_tail: 'err' }, 't1'),
      ev('e2', 'log', 'Verify: verify command exited 0 (9.5s)', { exitCode: 0, stdout_tail: 'ok', stderr_tail: '' }, 't2'),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ index: 1, kind: 'command', exitCode: 1, durationSec: 2, passed: false, stdoutTail: 'out', stderrTail: 'err' });
    expect(rows[1]).toMatchObject({ index: 2, kind: 'command', exitCode: 0, durationSec: 9.5, passed: true });
  });

  it('marks a timed-out kill as failed regardless of the exit code', () => {
    const rows = verifyAttemptsOf([
      ev('e1', 'log', 'Verify: verify command exited 124 (30.0s) (killed after timeout)', { exitCode: 124 }, 't1'),
    ]);
    expect(rows[0]).toMatchObject({ timedOut: true, passed: false });
  });

  it('includes agent run start/finish markers and contract violations', () => {
    const rows = verifyAttemptsOf([
      lifecycle('e1', 'Verify verification started (agent)', 't1', {}),
      ev('e2', 'output_contract_violation', 'Verify: no output schema declared', { nodeKey: 'verify_1' }, 't2'),
      lifecycle('e3', 'Verify verification finished', 't3', {}),
    ]);
    expect(rows.map(r => r.kind)).toEqual(['agent', 'contract', 'agent']);
    expect(rows[1].passed).toBe(false);
  });
});

describe('fixRunMarkersOf', () => {
  it('matches every fix-run lifecycle marker regardless of case', () => {
    const markers = fixRunMarkersOf([
      lifecycle('e1', 'Verify: verification failed. Fix run 1/3', 't1', { attempt: 1 }),
      lifecycle('e2', 'Verify: sandbox restarted for fix run 1', 't2', { attempt: 1 }),
      lifecycle('e3', 'Verify: sandbox healthy again after fix run 1', 't3', { attempt: 1 }),
      lifecycle('e4', 'Verify: sandbox ready', 't4', {}),
    ]);
    expect(markers.map(m => m.id)).toEqual(['e1', 'e2', 'e3']);
  });
});

describe('verdictOf', () => {
  it('is null while the node runs', () => {
    expect(verdictOf(node({ status: 'running' }))).toBeNull();
  });

  it('reads passed from the output and flags watch mode', () => {
    expect(verdictOf(node({ status: 'done', output: { passed: true } }))).toEqual({ passed: true, watchMode: true });
    expect(verdictOf(node({ status: 'failed', output: { passed: false }, config: { max_fix_attempts: 2 } }))).toEqual({
      passed: false,
      watchMode: false,
    });
  });

  it('reports a failed run without a verdict as passed null', () => {
    expect(verdictOf(node({ status: 'failed', output: {} }))).toEqual({ passed: null, watchMode: true });
  });
});

describe('runStepsOf', () => {
  it('a fresh running node is provisioning-active with everything else pending', () => {
    const steps = runStepsOf({ node: node({ status: 'running', config: { timeout_ms: 600_000 } }), nodeEvents: [] });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('active');
    expect(byId.get(VERIFY_STEP.HEALTH)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.TEARDOWN)?.status).toBe('pending');
    expect(byId.has(VERIFY_STEP.FIX)).toBe(false); // watch mode: no fix loop
  });

  it('a verifying run marks provisioning/health done and verifying active with the attempt count', () => {
    const n = node({
      status: 'running',
      config: { max_fix_attempts: 3 },
      artifacts: [art('verify_progress', { phase: 'verifying', deadlineAt: 999, fixes: 0 }, 1)],
    });
    const steps = runStepsOf({
      node: n,
      nodeEvents: [
        lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', 't1'),
        lifecycle('e2', 'Verify: sandbox ready at http://127.0.0.1:1', 't2'),
      ],
    });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('done');
    expect(byId.get(VERIFY_STEP.HEALTH)?.status).toBe('done');
    expect(byId.get(VERIFY_STEP.VERIFYING)).toMatchObject({ status: 'active', detail: 'attempt 1' });
    expect(byId.get(VERIFY_STEP.FIX)?.status).toBe('pending');
  });

  it('the durable fixing phase puts the fix loop active and verifying on hold — no events needed', () => {
    const n = node({
      status: 'running',
      config: { max_fix_attempts: 3 },
      artifacts: [art('verify_progress', { phase: 'fixing', deadlineAt: 999, fixes: 1 }, 1)],
    });
    const steps = runStepsOf({ node: n, nodeEvents: [] });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('done');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.FIX)).toMatchObject({ status: 'active', detail: 'fix run 1 of 3' });
  });

  it('the durable health phase (restart + health wait after a fix run) keeps the fix loop active', () => {
    const n = node({
      status: 'running',
      config: { max_fix_attempts: 3 },
      artifacts: [art('verify_progress', { phase: 'health', deadlineAt: 999, fixes: 1 }, 1)],
    });
    const steps = runStepsOf({ node: n, nodeEvents: [] });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.FIX)).toMatchObject({ status: 'active', detail: 'fix run 1 of 3' });
  });

  it('the durable verifying phase after a spent fix run re-activates verifying — marker ordering no longer decides', () => {
    const n = node({
      status: 'running',
      config: { max_fix_attempts: 3 },
      artifacts: [art('verify_progress', { phase: 'verifying', deadlineAt: 999, fixes: 1 }, 1)],
    });
    const steps = runStepsOf({
      node: n,
      nodeEvents: [
        lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', 't1'),
        ev('e2', 'log', 'Verify: verify command exited 1 (2.0s)', { exitCode: 1 }, 't2'),
        lifecycle('e3', 'Verify: sandbox restarted for fix run 1', 't3', { attempt: 1 }),
      ],
    });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.VERIFYING)).toMatchObject({ status: 'active', detail: 'attempt 2' });
    expect(byId.get(VERIFY_STEP.FIX)?.status).toBe('done');
  });

  it('a terminal pass marks every step done and teardown reports the container removed', () => {
    const steps = runStepsOf({
      node: node({ status: 'done', output: { passed: true } }),
      nodeEvents: [lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', 't1')],
    });
    expect(steps.every(s => s.status === 'done')).toBe(true);
    expect(steps.find(s => s.id === VERIFY_STEP.TEARDOWN)?.detail).toBe('container removed');
  });

  it('a terminal fail after spent fix budget marks verifying failed and fix done', () => {
    const n = node({
      status: 'failed',
      output: { passed: false },
      config: { max_fix_attempts: 2 },
      artifacts: [art('verify_progress', { phase: 'verifying', deadlineAt: 999, fixes: 2 }, 1)],
    });
    const steps = runStepsOf({
      node: n,
      nodeEvents: [lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', 't1')],
    });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('failed');
    expect(byId.get(VERIFY_STEP.FIX)?.status).toBe('done');
  });
});

describe('worktreeFactsOf', () => {
  const wtEvent = (id: string, type: string, message: string, createdAt: string, data: Record<string, unknown> = {}) =>
    ev(id, type, message, { ...data, activityGroup: 'worktree' }, createdAt);

  it('parses branch, dir and created/reused from the ensure events', () => {
    const facts = worktreeFactsOf([
      wtEvent('e1', 'lifecycle', 'Verify: setting up worktree (branch feat/a)…', '2026-01-01T00:00:00.000Z', { branch: 'feat/a' }),
      wtEvent(
        'e2',
        'lifecycle',
        'Verify: worktree created at /wt/flow (branch feat/a off main)',
        '2026-01-01T00:00:08.000Z',
        { worktree: '/wt/flow', branch: 'feat/a', base: 'main' }
      ),
    ]);
    expect(facts).toMatchObject({
      branch: 'feat/a',
      dir: '/wt/flow',
      reused: false,
      startedAt: '2026-01-01T00:00:00.000Z',
      readyAt: '2026-01-01T00:00:08.000Z',
      fatalFailure: null,
      depsFailure: null,
    });
  });

  it('parses the deps policy, actions and the non-fatal failure', () => {
    const facts = worktreeFactsOf([
      wtEvent('e1', 'lifecycle', 'Verify: setting up worktree deps (lockfile pnpm-lock.yaml)…', 't1', { policy: 'lockfile pnpm-lock.yaml' }),
      wtEvent('e2', 'log', 'Packages: +412', 't2', {}),
      wtEvent('e3', 'error', 'Verify: worktree deps setup failed: pnpm install exited 1', 't3', {}),
    ]);
    expect(facts).toMatchObject({
      depsPolicy: 'lockfile pnpm-lock.yaml',
      depsFailure: 'Verify: worktree deps setup failed: pnpm install exited 1',
      fatalFailure: null,
      readyAt: null,
    });
  });

  it('recognizes the registered-checkout binding when worktrees are disabled', () => {
    const facts = worktreeFactsOf([
      wtEvent('e1', 'lifecycle', 'Verify: running in the registered checkout (/repo). Worktrees disabled', 't1', { branch: 'main' }),
    ]);
    expect(facts).toMatchObject({ registeredCheckout: true, dir: '/repo', branch: 'main', reused: null });
  });

  it('captures the fatal setup failure', () => {
    const facts = worktreeFactsOf([
      wtEvent('e1', 'error', 'Verify: worktree setup failed (git worktree add timed out)', 't1', {}),
    ]);
    expect(facts.fatalFailure).toContain('git worktree add timed out');
  });

  it('returns nulls without worktree events', () => {
    expect(worktreeFactsOf([]).dir).toBeNull();
    expect(worktreeFactsOf([lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', 't1')]).startedAt).toBeNull();
  });
});

describe('agentActivityOf', () => {
  it('keeps tool events and agent-run lifecycle markers only', () => {
    const activity = agentActivityOf([
      ev('e1', 'tool', 'sandbox_exec: finished', { status: 'finished' }, 't1'),
      lifecycle('e2', 'Verify verification started (agent)', 't2', {}),
      ev('e3', 'lifecycle', 'worktree ready', { activityGroup: 'worktree' }, 't3'),
      ev('e4', 'status', 'run started', null, 't4'),
    ]);
    expect(activity.map(e => e.id)).toEqual(['e1', 'e2']);
  });
});
