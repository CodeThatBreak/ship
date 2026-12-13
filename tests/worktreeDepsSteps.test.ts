/**
 * The worktree step's deps-pass state (the reported bug): the engine emits
 * `worktree.ready` BEFORE the dep-setup pipeline runs, so "Worktree setup
 * done" must NOT key on the ready marker while `yarn install` / the setup
 * command are still running. A deps pass that began after this run's ready
 * marker keeps the step active until its outcome lands, and the pipeline's
 * per-step rows (the per-step `worktree.deps_<step>_*` codes) show which step
 * is running. Uncoded (legacy) rows are ignored entirely — classification is
 * by code only, never by message text.
 */
import { describe, expect, it } from 'vitest';
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { worktreeFactsOf, hasWorktreeActivity } from '@/components/flows/panels/worktree/utils/worktreeFacts';
import { worktreeActivitiesOf, worktreeStatusOf } from '@/components/flows/panels/worktree/utils/worktreeStep';

const ev = (id: string, type: string, message: string, createdAt: string, data: Record<string, unknown> = {}, code?: string): FeedEvent => ({
  id,
  flowId: 'flw_1',
  nodeId: 'node_1',
  type,
  message,
  data,
  createdAt,
  activityGroup: 'worktree',
  ...(code != null ? { code } : {}),
});

const readyRow = () => ev('e2', 'lifecycle', 'worktree created at /wt (branch dev/x)', '2026-01-01T00:00:02.000Z', { reused: false }, EVENT_CODE.WORKTREE_READY);

describe('worktreeFactsOf — the deps pass', () => {
  it('tracks the pass start, its per-step rows and the outcome separately from the binding', () => {
    const facts = worktreeFactsOf([
      ev('e1', 'lifecycle', 'setting up worktree (branch dev/x)…', '2026-01-01T00:00:00.000Z', {}, EVENT_CODE.WORKTREE_SETUP_STARTED),
      readyRow(),
      ev('e3', 'lifecycle', 'setting up worktree deps (yarn)…', '2026-01-01T00:00:03.000Z', {}, EVENT_CODE.WORKTREE_DEPS_STARTED),
      ev('e4', 'lifecycle', 'worktree deps step started: cache_copy', '2026-01-01T00:00:04.000Z', {}, EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_STARTED),
      ev('e5', 'lifecycle', 'worktree deps step finished: cache_copy', '2026-01-01T00:00:06.000Z', { durationMs: 2000 }, EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_FINISHED),
      ev('e6', 'lifecycle', 'worktree deps step started: install', '2026-01-01T00:00:07.000Z', {}, EVENT_CODE.WORKTREE_DEPS_INSTALL_STARTED),
      ev('e7', 'lifecycle', 'worktree deps ready: yarn install', '2026-01-01T00:01:30.000Z', { actions: ['yarn install'] }, EVENT_CODE.WORKTREE_DEPS_READY),
    ]);

    expect(facts.readyAt).toBe('2026-01-01T00:00:02.000Z'); // the binding marker
    expect(facts.depsStartedAt).toBe('2026-01-01T00:00:03.000Z');
    expect(facts.depsOutcomeAt).toBe('2026-01-01T00:01:30.000Z');
    expect(facts.depsSteps).toEqual([
      { id: 'e4', step: 'cache_copy', startedAt: '2026-01-01T00:00:04.000Z', finishedAt: '2026-01-01T00:00:06.000Z', durationMs: 2000 },
      { id: 'e6', step: 'install', startedAt: '2026-01-01T00:00:07.000Z', finishedAt: null, durationMs: null },
    ]);
  });
});

describe('worktreeStatusOf — the ready marker is not done while the deps pass runs', () => {
  const setupThenReady = () => [
    ev('e1', 'lifecycle', 'setting up worktree (branch dev/x)…', '2026-01-01T00:00:00.000Z', {}, EVENT_CODE.WORKTREE_SETUP_STARTED),
    readyRow(),
    ev('e3', 'lifecycle', 'setting up worktree deps (yarn)…', '2026-01-01T00:00:03.000Z', {}, EVENT_CODE.WORKTREE_DEPS_STARTED),
  ];

  it('a deps pass in flight (yarn install / setup command running) keeps the step active', () => {
    const facts = worktreeFactsOf(setupThenReady());
    expect(worktreeStatusOf(facts, true, false, false)).toBe('active');
  });

  it('the pass lands its outcome → the step is done (the ready marker alone never ticked it)', () => {
    const facts = worktreeFactsOf([
      ...setupThenReady(),
      ev('e4', 'lifecycle', 'worktree deps ready', '2026-01-01T00:01:30.000Z', {}, EVENT_CODE.WORKTREE_DEPS_READY),
    ]);
    expect(worktreeStatusOf(facts, true, false, false)).toBe('done');
  });

  it('a reuse with no new deps pass is done at the ready marker (the pass belongs to an older run)', () => {
    const facts = worktreeFactsOf([
      ev('e1', 'lifecycle', 'setting up worktree (branch dev/x)…', '2026-01-01T00:00:00.000Z', {}, EVENT_CODE.WORKTREE_SETUP_STARTED),
      readyRow(),
    ]);
    expect(worktreeStatusOf(facts, true, false, false)).toBe('done');
  });

  it('a deps pass that began BEFORE the ready marker belongs to a previous run — the current run reads ready', () => {
    const facts = worktreeFactsOf([
      ev('e1', 'lifecycle', 'setting up worktree deps', '2026-01-01T00:00:01.000Z', {}, EVENT_CODE.WORKTREE_DEPS_STARTED),
      readyRow(), // ready at 00:00:02 — after the recorded pass began
    ]);
    expect(worktreeStatusOf(facts, true, false, false)).toBe('done');
  });

  it('the node dying mid-pass fails the step (it never finished setting up)', () => {
    const facts = worktreeFactsOf(setupThenReady());
    expect(worktreeStatusOf(facts, false, true, false)).toBe('failed');
  });
});

describe('worktreeActivitiesOf — the per-step rows', () => {
  it('renders each step with its label, a finished row with its duration, the open one plain', () => {
    const rows = worktreeActivitiesOf([
      ev('e1', 'lifecycle', 'setting up worktree (branch dev/x)…', '2026-01-01T00:00:00.000Z', {}, EVENT_CODE.WORKTREE_SETUP_STARTED),
      readyRow(),
      ev('e3', 'lifecycle', 'setting up worktree deps (yarn)…', '2026-01-01T00:00:03.000Z', {}, EVENT_CODE.WORKTREE_DEPS_STARTED),
      ev('e4', 'lifecycle', 'worktree deps step started: cache_copy', '2026-01-01T00:00:04.000Z', {}, EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_STARTED),
      ev('e5', 'lifecycle', 'worktree deps step finished: cache_copy', '2026-01-01T00:00:06.000Z', { durationMs: 2000 }, EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_FINISHED),
      ev('e6', 'log', 'yarn install copied cache .turbo from the hub', '2026-01-01T00:00:07.000Z'),
      ev('e7', 'lifecycle', 'worktree deps step started: setup_command', '2026-01-01T00:00:08.000Z', {}, EVENT_CODE.WORKTREE_DEPS_SETUP_COMMAND_STARTED),
    ]);

    const stepRows = rows.filter(r => r.kind === 'deps');
    expect(stepRows.map(r => r.label)).toEqual([
      'Deps setup',
      'Cache copy',
      'Setup command',
    ]);
    // the finished marker closed the started row in place — one row per step,
    // its duration in the meta (no "…done" twin)
    const cacheRow = stepRows.find(r => r.label === 'Cache copy');
    expect(cacheRow?.meta).toBe('2.0s');
    expect(cacheRow?.metaTone).toBe('success');
    // the finished step stopped spinning; the still-open one spins
    expect(cacheRow?.spinning).toBe(false);
    expect(stepRows.find(r => r.label === 'Setup command')?.spinning).toBe(true);
    // the free-form dep-setup log rows are uncoded — filtered out entirely
    expect(rows.some(r => r.label.includes('copied cache .turbo'))).toBe(false);
  });
});

describe('step pairing — one row per step execution', () => {
  it('pairs a finished marker that precedes its started marker in the array (sorted into emission order)', () => {
    const events = [
      ev('e5', 'lifecycle', 'worktree deps step finished: cache_copy', '2026-01-01T00:00:06.000Z', { durationMs: 2000 }, EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_FINISHED),
      ev('e4', 'lifecycle', 'worktree deps step started: cache_copy', '2026-01-01T00:00:04.000Z', {}, EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_STARTED),
    ];
    const rows = worktreeActivitiesOf(events).filter(r => r.label.includes('Cache copy'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: 'Cache copy', meta: '2.0s', metaTone: 'success', spinning: false });
    expect(worktreeFactsOf(events).depsSteps).toEqual([
      { id: 'e4', step: 'cache_copy', startedAt: '2026-01-01T00:00:04.000Z', finishedAt: '2026-01-01T00:00:06.000Z', durationMs: 2000 },
    ]);
  });

  it('an open step row does not spin once the run is terminal (died mid-step)', () => {
    const events = [
      ev('e4', 'lifecycle', 'worktree deps step started: install', '2026-01-01T00:00:04.000Z', {}, EVENT_CODE.WORKTREE_DEPS_INSTALL_STARTED),
    ];
    expect(worktreeActivitiesOf(events)[0]?.spinning).toBe(true);
    expect(worktreeActivitiesOf(events, { terminal: true })[0]?.spinning).toBe(false);
  });

  it('drops a finished marker whose started row fell out of the ring — no "…done" twin', () => {
    const events = [
      ev('e5', 'lifecycle', 'worktree deps step finished: config_sync', '2026-01-01T00:00:06.000Z', { durationMs: 100 }, EVENT_CODE.WORKTREE_DEPS_CONFIG_SYNC_FINISHED),
    ];
    expect(worktreeActivitiesOf(events).some(r => r.label.includes('Config sync'))).toBe(false);
    expect(worktreeFactsOf(events).depsSteps).toEqual([]);
  });
});

describe('uncoded (legacy) rows', () => {
  it('are ignored — matching message text without a code yields no facts and no rows', () => {
    const legacy = [
      ev('e1', 'lifecycle', 'setting up worktree (branch dev/x)…', '2026-01-01T00:00:00.000Z'),
      ev('e2', 'lifecycle', 'worktree created at /wt (branch dev/x)', '2026-01-01T00:00:02.000Z', { reused: false }),
      ev('e3', 'lifecycle', 'setting up worktree deps (yarn)…', '2026-01-01T00:00:03.000Z'),
      ev('e4', 'lifecycle', 'worktree deps ready: yarn install', '2026-01-01T00:01:30.000Z', { actions: ['yarn install'] }),
    ];
    const facts = worktreeFactsOf(legacy);
    expect(facts.startedAt).toBeNull();
    expect(facts.readyAt).toBeNull();
    expect(facts.depsStartedAt).toBeNull();
    expect(facts.depsOutcomeAt).toBeNull();
    expect(facts.depsSteps).toEqual([]);
    // only the empty-state hint renders
    expect(worktreeActivitiesOf(legacy).map(r => r.label)).toEqual([
      'The flow worktree is set up before the run proceeds.',
    ]);
  });
});

describe('hasWorktreeActivity', () => {
  it('the deps step rows count as activity (the card gates on them)', () => {
    const plainLog = { ...ev('e1', 'log', 'yarn install', 't1') };
    delete (plainLog as Record<string, unknown>).activityGroup;
    expect(hasWorktreeActivity([plainLog])).toBe(false);
    // uncoded rows are filtered out even in the worktree group (the helper
    // stamps activityGroup: 'worktree' on every row it builds)
    expect(hasWorktreeActivity([ev('e2', 'lifecycle', 'setting up worktree (branch dev/x)…', 't1')])).toBe(false);
    expect(
      hasWorktreeActivity([ev('e1', 'lifecycle', 'step started: install', 't1', {}, EVENT_CODE.WORKTREE_DEPS_INSTALL_STARTED)])
    ).toBe(true);
  });
});
