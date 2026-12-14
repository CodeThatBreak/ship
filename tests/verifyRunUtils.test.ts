import { describe, expect, it } from 'vitest';
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import type { Node } from '@/types/flow';
import { VERIFY_STEP } from '@/components/flows/panels/views/components/verifyView/constants/verify';
import { worktreeFactsOf } from '@/components/flows/panels/worktree/utils/worktreeFacts';
import { agentActivityOf, fixRunMarkersOf, pairDurations } from '@/components/flows/panels/views/components/verifyView/utils/agentActivity';
import { deploymentFactsOf } from '@/components/flows/panels/views/components/verifyView/utils/deploymentFacts';
import { healthWindowOf } from '@/components/flows/panels/views/components/verifyView/utils/healthWindow';
import { runStepsOf } from '@/components/flows/panels/views/components/verifyView/utils/runSteps';
import { sandboxFactsOf } from '@/components/flows/panels/views/components/verifyView/utils/sandboxFacts';
import { latestProgressOf, verdictOf } from '@/components/flows/panels/views/components/verifyView/utils/verifyArtifacts';
import { verifyAttemptsOf } from '@/components/flows/panels/views/components/verifyView/utils/verifyAttempts';
import { maxFixAttemptsOf, verifyModeOf } from '@/components/flows/panels/views/components/verifyView/utils/verifyConfig';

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

/** A coded row: the engine's post-migration shape — a `code` column, facts in
 *  named `data` keys, and (when given) the activity group on the column, not
 *  in `data` (Phase 2 emitters stopped dual-writing). */
const coded = (
  id: string,
  code: string,
  type: string,
  message: string,
  createdAt: string,
  data: Record<string, unknown> = {},
  activityGroup?: string,
): FeedEvent =>
  ev(id, type, message, data, createdAt, {
    code,
    ...(activityGroup != null ? { activityGroup } : {}),
  });

const sandboxCoded = (
  id: string,
  code: string,
  message: string,
  createdAt: string,
  data: Record<string, unknown> = {},
): FeedEvent => coded(id, code, 'lifecycle', message, createdAt, data, 'sandbox');

const worktreeCoded = (
  id: string,
  code: string,
  type: string,
  message: string,
  createdAt: string,
  data: Record<string, unknown> = {},
): FeedEvent => coded(id, code, type, message, createdAt, data, 'worktree');

/** A coded agent-run row carrying the engine's correlation stamp
 *  (`correlationId = runId`, Phase 1) — the pairing key for `pairDurations`. */
const correlated = (
  id: string,
  code: string,
  type: string,
  message: string,
  createdAt: string,
  data: Record<string, unknown> = {},
  correlationId: string | null = 'run_1',
): FeedEvent => ({ ...coded(id, code, type, message, createdAt, data), correlationId });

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
      phaseStarts: {},
      healthTimeoutAt: null,
      bootFailedAt: null,
      probeFailures: [],
      previewFailures: [],
    });
  });

  it('returns nulls when no sandbox events exist', () => {
    expect(sandboxFactsOf([])).toEqual({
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
    });
  });

  it('reads image/container/baseUrl from named data keys on coded rows — message-independent', () => {
    const facts = sandboxFactsOf([
      sandboxCoded('e1', EVENT_CODE.SANDBOX_PROVISIONING, 'a completely different message', '2026-01-01T00:00:00.000Z', {
        image: 'node:22',
        container: 'devflow-sbx-abc',
      }),
      sandboxCoded('e2', EVENT_CODE.SANDBOX_READY, 'unrelated words entirely', '2026-01-01T00:00:12.000Z', {
        baseUrl: 'http://127.0.0.1:5',
      }),
    ]);
    expect(facts).toEqual({
      image: 'node:22',
      baseUrl: 'http://127.0.0.1:5',
      container: 'devflow-sbx-abc',
      provisionedAt: '2026-01-01T00:00:00.000Z',
      readyAt: '2026-01-01T00:00:12.000Z',
      phaseStarts: {},
      healthTimeoutAt: null,
      bootFailedAt: null,
      probeFailures: [],
      previewFailures: [],
    });
  });

  it('gates coded rows on the activityGroup column (no data.activityGroup is written anymore)', () => {
    const facts = sandboxFactsOf([
      coded('e1', EVENT_CODE.SANDBOX_READY, 'lifecycle', 'msg', 't1', { baseUrl: 'http://127.0.0.1:5' }, 'sandbox'),
      coded('e2', EVENT_CODE.WORKTREE_READY, 'lifecycle', 'worktree ready', 't2', { reused: true }, 'worktree'),
    ]);
    expect(facts).toMatchObject({ baseUrl: 'http://127.0.0.1:5', readyAt: 't1' });
  });

  it('reads the bring-up sub-phase starts, the probe failures and the health terminations from their codes', () => {
    const facts = sandboxFactsOf([
      sandboxCoded('e1', EVENT_CODE.SANDBOX_PULL_STARTED, 'sandbox pulling image node:22…', 't1'),
      sandboxCoded('e2', EVENT_CODE.SANDBOX_INSTALL_STARTED, 'sandbox installing dependencies…', 't2'),
      sandboxCoded('e3', EVENT_CODE.SANDBOX_START_STARTED, 'sandbox starting app…', 't3'),
      sandboxCoded('e4', EVENT_CODE.SANDBOX_HEALTH_PROBE_FAILED, 'health probe failed', 't4', { detail: 'HTTP 404 at /' }),
      sandboxCoded('e5', EVENT_CODE.SANDBOX_HEALTH_PROBE_FAILED, 'health probe failed', 't5', { detail: 'connection refused at /' }),
      sandboxCoded('e6', EVENT_CODE.SANDBOX_HEALTH_TIMEOUT, 'health check timed out', 't6'),
    ]);
    expect(facts.phaseStarts).toEqual({ pull: 't1', install: 't2', start: 't3' });
    expect(facts.probeFailures).toEqual([
      { id: 'e4', createdAt: 't4', detail: 'HTTP 404 at /' },
      { id: 'e5', createdAt: 't5', detail: 'connection refused at /' },
    ]);
    expect(facts.healthTimeoutAt).toBe('t6');
    expect(facts.bootFailedAt).toBeNull();
  });

  it('classifies the boot failure by code and the pre-code phase messages by their tracker copy', () => {
    const facts = sandboxFactsOf([
      ev('e1', 'lifecycle', 'sandbox pulling image node:22…', { activityGroup: 'sandbox' }, 't1'),
      coded('e2', EVENT_CODE.SANDBOX_BOOT_FAILED, 'lifecycle', 'sandbox container devflow-sbx-1 exited before becoming healthy', 't2', { container: 'devflow-sbx-1' }, 'sandbox'),
    ]);
    expect(facts.phaseStarts).toEqual({ pull: 't1' });
    expect(facts.bootFailedAt).toBe('t2');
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

  it('joins every contract issue onto the contract row, not only the headline', () => {
    const rows = verifyAttemptsOf([
      ev(
        'e1',
        'output_contract_violation',
        'Verify: failures: Required',
        { nodeKey: 'verify_1', issues: ['failures: Required', 'total: Expected number'] },
        't1'
      ),
    ]);
    expect(rows[0]?.contractViolation).toBe('failures: Required; total: Expected number');
  });

  it('reads preview deploy failures by code, ahead of the sandbox-group gate', () => {
    const facts = sandboxFactsOf([
      coded('e1', EVENT_CODE.VERIFY_PREVIEW_FAILED, 'lifecycle', 'Verify: preview deploy failed — docker down', 't1', {}),
    ]);
    expect(facts.previewFailures).toEqual([
      { id: 'e1', createdAt: 't1', detail: 'Verify: preview deploy failed — docker down' },
    ]);
  });

  it('reads exitCode, durationMs and timedOut from data keys on coded rows — message-independent', () => {
    const rows = verifyAttemptsOf([
      coded('e1', EVENT_CODE.VERIFY_ATTEMPT_FINISHED, 'log', 'the command ended somehow', 't1', {
        exitCode: 3,
        durationMs: 4500,
        timedOut: true,
        stdout_tail: 'out',
        stderr_tail: 'err',
      }),
      coded('e2', EVENT_CODE.VERIFY_ATTEMPT_FINISHED, 'log', 'a passing run', 't2', { exitCode: 0, durationMs: 500 }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      kind: 'command',
      exitCode: 3,
      durationSec: 4.5,
      timedOut: true,
      passed: false,
      stdoutTail: 'out',
      stderrTail: 'err',
    });
    expect(rows[1]).toMatchObject({ kind: 'command', exitCode: 0, durationSec: 0.5, timedOut: false, passed: true });
  });

  it('embraced change: the fix run\u2019s agent_run.started/finished now gain attempt rows (codes are label-independent)', () => {
    const rows = verifyAttemptsOf([
      coded('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification fix started (agent)', 't1'),
      coded('e2', EVENT_CODE.AGENT_RUN_FINISHED, 'lifecycle', 'verification fix finished', 't2'),
    ]);
    expect(rows.map(r => [r.kind, r.message])).toEqual([
      ['agent', 'verification fix started (agent)'],
      ['agent', 'verification fix finished'],
    ]);
  });

  it('pre-code rows keep the legacy regex — the fix-run message alone yields no agent row', () => {
    const rows = verifyAttemptsOf([lifecycle('e1', 'Verify verification fix started (agent)', 't1', {})]);
    expect(rows).toEqual([]);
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

  it('matches fix markers by code on coded rows — message-independent', () => {
    const markers = fixRunMarkersOf([
      sandboxCoded('e1', EVENT_CODE.VERIFY_FIX_STARTED, 'anything at all', 't1', { attempt: 1 }),
      sandboxCoded('e2', EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX, 'different words', 't2', { attempt: 1 }),
      sandboxCoded('e3', EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX, 'more words', 't3', { attempt: 1 }),
      sandboxCoded('e4', EVENT_CODE.SANDBOX_READY, 'sandbox ready', 't4', {}),
    ]);
    expect(markers.map(m => m.id)).toEqual(['e1', 'e2', 'e3']);
  });
});

describe('verdictOf', () => {
  it('is null while the node runs', () => {
    expect(verdictOf(node({ status: 'running' }))).toBeNull();
  });

  it('is visible at the awaiting_approval hold — the human needs the verdict to decide', () => {
    expect(verdictOf(node({ status: 'awaiting_approval', output: { passed: false } }))).toEqual({
      passed: false,
      watchMode: true,
    });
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
  it('a fresh running node holds every engine step pending — with no sandbox evidence the worktree ensure is what runs', () => {
    const steps = runStepsOf({ node: node({ status: 'running', config: { timeout_ms: 600_000 } }), nodeEvents: [] });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.HEALTH)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.TEARDOWN)?.status).toBe('pending');
    expect(byId.has(VERIFY_STEP.FIX)).toBe(false); // watch mode: no fix loop
  });

  it('a sub-phase begin is positive sandbox evidence — the provisioning step turns active', () => {
    const steps = runStepsOf({
      node: node({ status: 'running', config: { timeout_ms: 600_000 } }),
      nodeEvents: [sandboxCoded('e1', EVENT_CODE.SANDBOX_PULL_STARTED, 'sandbox pulling image node:22…', 't1')],
    });
    expect(steps.find(s => s.id === VERIFY_STEP.PROVISIONING)?.status).toBe('active');
    expect(steps.find(s => s.id === VERIFY_STEP.VERIFYING)?.status).toBe('pending');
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

  it('the durable health phase (restart + health wait after a fix run) puts the health step active and the fix loop done', () => {
    const n = node({
      status: 'running',
      config: { max_fix_attempts: 3 },
      artifacts: [art('verify_progress', { phase: 'health', deadlineAt: 999, fixes: 1 }, 1)],
    });
    const steps = runStepsOf({ node: n, nodeEvents: [] });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.HEALTH)?.status).toBe('active');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.FIX)?.status).toBe('done'); // the fix run itself has finished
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

  it('a coded sandbox ready event (any message text) marks provisioning done', () => {
    const steps = runStepsOf({
      node: node({ status: 'running' }),
      nodeEvents: [sandboxCoded('e1', EVENT_CODE.SANDBOX_READY, 'completely different text', 't1', { baseUrl: 'http://127.0.0.1:1' })],
    });
    expect(steps.find(s => s.id === VERIFY_STEP.PROVISIONING)?.status).toBe('done');
  });

  it('while the worktree phase runs, the sandbox step holds at pending — the steps never spin together', () => {
    const steps = runStepsOf({
      node: node({ status: 'running', config: { timeout_ms: 600_000 } }),
      nodeEvents: [worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'lifecycle', 'setting up worktree', 't1')],
    });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.HEALTH)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
  });

  it('a ready worktree alone is not sandbox evidence — provisioning holds at pending (the engine sequences worktree first)', () => {
    const steps = runStepsOf({
      node: node({ status: 'running', config: { timeout_ms: 600_000 } }),
      nodeEvents: [
        worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'lifecycle', 'setting up worktree', 't1'),
        worktreeCoded('e2', EVENT_CODE.WORKTREE_READY, 'lifecycle', 'worktree created', 't2', { reused: false }),
      ],
    });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('pending');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('pending');
  });

  it('a sandbox that has begun provisioning implies the worktree settled — the sandbox step spins even without the ready row', () => {
    const steps = runStepsOf({
      node: node({ status: 'running', config: { timeout_ms: 600_000 } }),
      nodeEvents: [
        worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'lifecycle', 'setting up worktree', 't1'),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_PROVISIONING, 'sandbox provisioning', 't2', { image: 'node:22' }),
      ],
    });
    expect(steps.find(s => s.id === VERIFY_STEP.PROVISIONING)?.status).toBe('active');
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

  it('the awaiting_approval hold counts as concluded — verifying shows the verdict, not a spinner', () => {
    const steps = runStepsOf({
      node: node({ status: 'awaiting_approval', output: { passed: false }, config: { max_fix_attempts: 0 } }),
      nodeEvents: [lifecycle('e1', 'Verify: sandbox ready at http://127.0.0.1:1', 't1')],
    });
    const byId = new Map(steps.map(s => [s.id, s]));
    expect(byId.get(VERIFY_STEP.PROVISIONING)?.status).toBe('done');
    expect(byId.get(VERIFY_STEP.VERIFYING)?.status).toBe('failed');
    expect(byId.get(VERIFY_STEP.TEARDOWN)?.status).toBe('done');
    expect(byId.get(VERIFY_STEP.TEARDOWN)?.detail).toBe('container removed');
  });
});

describe('healthWindowOf (the health wait\u2019s live budget clock)', () => {
  const BUDGET_MS = 120_000;

  it('opens at the app-start phase and derives the deadline from the health budget', () => {
    const window = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_PROVISIONING, 'sandbox provisioning', '2026-01-01T00:00:00.000Z', { image: 'node:22' }),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_START_STARTED, 'sandbox starting app…', '2026-01-01T00:00:05.000Z'),
      ],
      BUDGET_MS
    );
    expect(window).toEqual({
      startedAt: '2026-01-01T00:00:05.000Z',
      deadlineAt: Date.parse('2026-01-01T00:00:05.000Z') + BUDGET_MS,
    });
  });

  it('opens at the fix loop\u2019s restart marker and closes at the healthy-again marker', () => {
    const open = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX, 'sandbox restarted for fix run 1', '2026-01-01T00:01:00.000Z', { attempt: 1 }),
      ],
      BUDGET_MS
    );
    expect(open?.startedAt).toBe('2026-01-01T00:01:00.000Z');

    const closed = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX, 'sandbox restarted for fix run 1', '2026-01-01T00:01:00.000Z', { attempt: 1 }),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX, 'sandbox healthy again after fix run 1', '2026-01-01T00:01:30.000Z', { attempt: 1 }),
      ],
      BUDGET_MS
    );
    expect(closed).toBeNull();
  });

  it('closes at the sandbox ready, the timeout and the boot failure', () => {
    const ready = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_START_STARTED, 'sandbox starting app…', '2026-01-01T00:00:05.000Z'),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_READY, 'sandbox ready at http://127.0.0.1:1', '2026-01-01T00:00:40.000Z', { baseUrl: 'http://127.0.0.1:1' }),
      ],
      BUDGET_MS
    );
    expect(ready).toBeNull();

    const timedOut = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_START_STARTED, 'sandbox starting app…', '2026-01-01T00:00:05.000Z'),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_HEALTH_TIMEOUT, 'health check timed out', '2026-01-01T00:02:05.000Z'),
      ],
      BUDGET_MS
    );
    expect(timedOut).toBeNull();

    const bootFailed = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_START_STARTED, 'sandbox starting app…', '2026-01-01T00:00:05.000Z'),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_BOOT_FAILED, 'sandbox container exited before becoming healthy', '2026-01-01T00:00:20.000Z'),
      ],
      BUDGET_MS
    );
    expect(bootFailed).toBeNull();
  });

  it('a newer open re-opens the window after an older close (the next fix cycle)', () => {
    const window = healthWindowOf(
      [
        sandboxCoded('e1', EVENT_CODE.SANDBOX_START_STARTED, 'sandbox starting app…', '2026-01-01T00:00:05.000Z'),
        sandboxCoded('e2', EVENT_CODE.SANDBOX_READY, 'sandbox ready', '2026-01-01T00:00:40.000Z', { baseUrl: 'x' }),
        sandboxCoded('e3', EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX, 'sandbox restarted for fix run 1', '2026-01-01T00:01:00.000Z', { attempt: 1 }),
      ],
      BUDGET_MS
    );
    expect(window?.startedAt).toBe('2026-01-01T00:01:00.000Z');
  });

  it('returns null before the app container has started (the worktree/pull/install phases)', () => {
    expect(
      healthWindowOf(
        [
          sandboxCoded('e1', EVENT_CODE.SANDBOX_PROVISIONING, 'sandbox provisioning', 't1', { image: 'node:22' }),
          sandboxCoded('e2', EVENT_CODE.SANDBOX_PULL_STARTED, 'sandbox pulling image node:22…', 't2'),
          sandboxCoded('e3', EVENT_CODE.SANDBOX_INSTALL_STARTED, 'sandbox installing dependencies…', 't3'),
        ],
        BUDGET_MS
      )
    ).toBeNull();
  });
});

describe('worktreeFactsOf', () => {
  it('parses branch, dir and created/reused from the ensure events', () => {
    const facts = worktreeFactsOf([
      worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'lifecycle', 'Verify: setting up worktree (branch feat/a)…', '2026-01-01T00:00:00.000Z', { branch: 'feat/a' }),
      worktreeCoded(
        'e2',
        EVENT_CODE.WORKTREE_READY,
        'lifecycle',
        'Verify: worktree created at /wt/flow (branch feat/a off main)',
        '2026-01-01T00:00:08.000Z',
        { worktree: '/wt/flow', branch: 'feat/a', base: 'main', reused: false }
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
      worktreeCoded('e1', EVENT_CODE.WORKTREE_DEPS_STARTED, 'lifecycle', 'Verify: setting up worktree deps (lockfile pnpm-lock.yaml)…', 't1', { policy: 'lockfile pnpm-lock.yaml' }),
      ev('e2', 'log', 'Packages: +412', {}, 't2', { activityGroup: 'worktree' }),
      worktreeCoded('e3', EVENT_CODE.WORKTREE_DEPS_FAILED, 'error', 'Verify: worktree deps setup failed: pnpm install exited 1', 't3', {}),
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
      worktreeCoded('e1', EVENT_CODE.WORKTREE_CHECKOUT, 'lifecycle', 'Verify: running in the registered checkout (/repo). Worktrees disabled', 't1', { branch: 'main', dir: '/repo' }),
    ]);
    expect(facts).toMatchObject({ registeredCheckout: true, dir: '/repo', branch: 'main', reused: null });
  });

  it('captures the fatal setup failure', () => {
    const facts = worktreeFactsOf([
      worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_FAILED, 'error', 'Verify: worktree setup failed (git worktree add timed out)', 't1', {}),
    ]);
    expect(facts.fatalFailure).toContain('git worktree add timed out');
  });

  it('returns nulls without worktree events', () => {
    expect(worktreeFactsOf([]).dir).toBeNull();
    expect(worktreeFactsOf([lifecycle('e1', 'Verify: sandbox provisioning (image node:22)…', 't1')]).startedAt).toBeNull();
  });

  it('reads reused and dir from named data keys on coded rows — message-independent', () => {
    const facts = worktreeFactsOf([
      worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'lifecycle', 'provisioning chatter', '2026-01-01T00:00:00.000Z', {
        branch: 'feat/a',
      }),
      worktreeCoded('e2', EVENT_CODE.WORKTREE_READY, 'lifecycle', 'an unrelated sentence', '2026-01-01T00:00:08.000Z', {
        worktree: '/wt/flow',
        branch: 'feat/a',
        reused: true,
      }),
    ]);
    expect(facts).toMatchObject({
      branch: 'feat/a',
      dir: '/wt/flow',
      reused: true,
      startedAt: '2026-01-01T00:00:00.000Z',
      readyAt: '2026-01-01T00:00:08.000Z',
    });
  });

  it('narrows data.reused on coded rows to real booleans — only true/false count', () => {
    const facts = worktreeFactsOf([
      worktreeCoded('e1', EVENT_CODE.WORKTREE_READY, 'lifecycle', 'msg', 't1', { reused: 'yes' }),
    ]);
    expect(facts.reused).toBeNull();
  });

  it('reads the checkout dir from data.dir on coded rows', () => {
    const facts = worktreeFactsOf([
      worktreeCoded('e1', EVENT_CODE.WORKTREE_CHECKOUT, 'lifecycle', 'msg', 't1', { dir: '/repo', branch: 'main' }),
    ]);
    expect(facts).toMatchObject({ registeredCheckout: true, dir: '/repo', branch: 'main' });
  });

  it('classifies the deps outcomes and failures by code with different messages', () => {
    const facts = worktreeFactsOf([
      worktreeCoded('e1', EVENT_CODE.WORKTREE_DEPS_STARTED, 'lifecycle', 'installing things', 't1', {
        policy: 'lockfile pnpm-lock.yaml',
      }),
      worktreeCoded('e2', EVENT_CODE.WORKTREE_DEPS_FAILED, 'error', 'boom', 't2', {}),
    ]);
    expect(facts).toMatchObject({ depsPolicy: 'lockfile pnpm-lock.yaml', depsFailure: 'boom' });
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

  it('embraced change: an errored agent run (type error) joins agent activity via its code', () => {
    const activity = agentActivityOf([
      coded('e1', EVENT_CODE.AGENT_RUN_ERRORED, 'error', 'verification ended with agent_error', 't1'),
      coded('e2', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification fix started (agent)', 't2'),
      ev('e3', 'status', 'run started', null, 't3'),
    ]);
    expect(activity.map(e => e.id)).toEqual(['e1', 'e2']);
  });
});

describe('pairDurations', () => {
  it('pairs a started/finished pair by correlationId — data.durationMs wins when stamped', () => {
    const rows = pairDurations([
      correlated('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification started (agent)', '2026-01-01T00:00:00.000Z'),
      correlated('e2', EVENT_CODE.AGENT_RUN_FINISHED, 'lifecycle', 'verification finished', '2026-01-01T00:00:12.000Z', { durationMs: 9000 }),
    ]);
    expect(rows).toEqual([
      { code: EVENT_CODE.AGENT_RUN_FINISHED, startedAt: '2026-01-01T00:00:00.000Z', durationMs: 9000, status: 'finished' },
    ]);
  });

  it('derives the duration from createdAt subtraction when durationMs is not stamped', () => {
    const rows = pairDurations([
      correlated('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification started (agent)', '2026-01-01T00:00:00.000Z'),
      correlated('e2', EVENT_CODE.AGENT_RUN_FINISHED, 'lifecycle', 'verification finished', '2026-01-01T00:00:12.000Z'),
    ]);
    expect(rows).toEqual([
      { code: EVENT_CODE.AGENT_RUN_FINISHED, startedAt: '2026-01-01T00:00:00.000Z', durationMs: 12000, status: 'finished' },
    ]);
  });

  it('excludes a start without a finish sibling', () => {
    const rows = pairDurations([
      correlated('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification started (agent)', '2026-01-01T00:00:00.000Z'),
    ]);
    expect(rows).toEqual([]);
  });

  it('includes an errored finish with its status, deriving the duration from createdAt', () => {
    const rows = pairDurations([
      correlated('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification started (agent)', '2026-01-01T00:00:00.000Z'),
      correlated('e2', EVENT_CODE.AGENT_RUN_ERRORED, 'error', 'verification ended with agent_error', '2026-01-01T00:00:03.000Z'),
    ]);
    expect(rows).toEqual([
      { code: EVENT_CODE.AGENT_RUN_ERRORED, startedAt: '2026-01-01T00:00:00.000Z', durationMs: 3000, status: 'errored' },
    ]);
  });

  it('ignores events without a correlationId — an uncorrelated event is not pairable', () => {
    const rows = pairDurations([
      coded('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification started (agent)', '2026-01-01T00:00:00.000Z'),
      coded('e2', EVENT_CODE.AGENT_RUN_FINISHED, 'lifecycle', 'verification finished', '2026-01-01T00:00:12.000Z'),
    ]);
    expect(rows).toEqual([]);
  });

  it('uses the oldest finish sibling when several share a correlationId', () => {
    const rows = pairDurations([
      correlated('e1', EVENT_CODE.AGENT_RUN_STARTED, 'lifecycle', 'verification started (agent)', '2026-01-01T00:00:00.000Z'),
      correlated('e2', EVENT_CODE.AGENT_RUN_FINISHED, 'lifecycle', 'first finish', '2026-01-01T00:00:05.000Z', { durationMs: 5000 }),
      correlated('e3', EVENT_CODE.AGENT_RUN_FINISHED, 'lifecycle', 'second finish', '2026-01-01T00:00:20.000Z', { durationMs: 20000 }),
    ]);
    expect(rows).toEqual([
      { code: EVENT_CODE.AGENT_RUN_FINISHED, startedAt: '2026-01-01T00:00:00.000Z', durationMs: 5000, status: 'finished' },
    ]);
  });
});

describe('deploymentFactsOf', () => {
  const emptyFacts = sandboxFactsOf([]);
  const source = (overrides: Partial<Parameters<typeof deploymentFactsOf>[0]['sandbox'] & object> = {}) => ({
    status: 'running',
    baseUrl: 'http://127.0.0.1:32123',
    containerName: 'devflow-sbx-node_1',
    provisionStartedAt: '2026-01-01T00:00:00.000Z',
    phase: null,
    spec: { image: 'node:22', containerPort: 3000, cpus: 4, memoryMb: 4096 },
    ...overrides,
  });

  it('shows the configured facts + engine default limits before deploy', () => {
    const facts = deploymentFactsOf({
      node: node({ status: 'pending', config: { image: 'node:20', app_port: 5173, run_command: 'npm run dev -- --host' } }),
      facts: emptyFacts,
      sandbox: null,
    });
    expect(facts).toMatchObject({
      deployed: false,
      urlLive: false,
      url: null,
      image: 'node:20',
      container: null,
      containerPort: 5173,
      cpus: 2,
      memoryMb: 2048,
      runCommand: 'npm run dev -- --host',
      startedAt: null,
    });
  });

  it('prefers the snapshot spec + live URL while running', () => {
    const facts = deploymentFactsOf({
      node: node({ config: { image: 'node:20', app_port: 5173 } }),
      facts: emptyFacts,
      sandbox: source(),
    });
    expect(facts).toMatchObject({
      deployed: true,
      urlLive: true,
      url: 'http://127.0.0.1:32123',
      image: 'node:22',
      container: 'devflow-sbx-node_1',
      containerPort: 3000,
      cpus: 4,
      memoryMb: 4096,
      runCommand: 'npm run dev',
      startedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('reads the URL as history after teardown (output fallback, never live)', () => {
    const facts = deploymentFactsOf({
      node: node({ status: 'done', output: { passed: true, baseUrl: 'http://127.0.0.1:31999' } }),
      facts: emptyFacts,
      sandbox: source({ status: 'done', baseUrl: null }),
    });
    expect(facts.url).toBe('http://127.0.0.1:31999');
    expect(facts.urlLive).toBe(false);
    expect(facts.deployed).toBe(true);
  });
});
