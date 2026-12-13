/**
 * The worktree step's deps-pass state (the reported bug): the engine emits
 * `worktree.ready` BEFORE the dep-setup pipeline runs, so "Worktree setup
 * done" must NOT key on the ready marker while `yarn install` / the setup
 * command are still running. A deps pass that began after this run's ready
 * marker keeps the step active until its outcome lands, and the pipeline's
 * per-step rows (`worktree.deps_step_*`) show which step is running.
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
      ev('e4', 'lifecycle', 'worktree deps step started', '2026-01-01T00:00:04.000Z', { step: 'cache_copy' }, EVENT_CODE.WORKTREE_DEPS_STEP_STARTED),
      ev('e5', 'lifecycle', 'worktree deps step finished', '2026-01-01T00:00:06.000Z', { step: 'cache_copy', durationMs: 2000 }, EVENT_CODE.WORKTREE_DEPS_STEP_FINISHED),
      ev('e6', 'lifecycle', 'worktree deps step started', '2026-01-01T00:00:07.000Z', { step: 'install' }, EVENT_CODE.WORKTREE_DEPS_STEP_STARTED),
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
      ev('e4', 'lifecycle', 'worktree deps step started', '2026-01-01T00:00:04.000Z', { step: 'cache_copy' }, EVENT_CODE.WORKTREE_DEPS_STEP_STARTED),
      ev('e5', 'lifecycle', 'worktree deps step finished', '2026-01-01T00:00:06.000Z', { step: 'cache_copy', durationMs: 2000 }, EVENT_CODE.WORKTREE_DEPS_STEP_FINISHED),
      ev('e6', 'log', 'yarn install copied cache .turbo from the hub', '2026-01-01T00:00:07.000Z'),
      ev('e7', 'lifecycle', 'worktree deps step started', '2026-01-01T00:00:08.000Z', { step: 'setup_command' }, EVENT_CODE.WORKTREE_DEPS_STEP_STARTED),
    ]);

    const stepRows = rows.filter(r => r.kind === 'deps');
    expect(stepRows.map(r => r.label)).toEqual([
      'Deps setup',
      'Cache copy',
      'Cache copy done',
      'Setup command',
    ]);
    const cacheDone = stepRows.find(r => r.label === 'Cache copy done');
    expect(cacheDone?.meta).toBe('2.0s');
    expect(cacheDone?.metaTone).toBe('success');
    // the free-form log rows still stream as the detail (terminal rows)
    expect(rows.some(r => r.kind === 'terminal' && r.label.includes('copied cache .turbo'))).toBe(true);
  });
});

describe('hasWorktreeActivity', () => {
  it('the deps step rows count as activity (the card gates on them)', () => {
    const plainLog = { ...ev('e1', 'log', 'yarn install', 't1') };
    delete (plainLog as Record<string, unknown>).activityGroup;
    expect(hasWorktreeActivity([plainLog])).toBe(false);
    expect(
      hasWorktreeActivity([ev('e1', 'lifecycle', 'step started', 't1', { step: 'install' }, EVENT_CODE.WORKTREE_DEPS_STEP_STARTED)])
    ).toBe(true);
  });
});
