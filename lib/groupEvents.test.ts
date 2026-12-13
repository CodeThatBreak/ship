import { describe, expect, it } from 'vitest';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP } from '@/constants/events';
import { EventGrouper, flowEventNodeKeys, type FeedEvent } from './groupEvents';

const baseEvent = (overrides: Partial<FeedEvent>): FeedEvent => ({
  id: 'ev_1',
  flowId: 'flw_1',
  nodeId: null,
  type: 'lifecycle',
  message: 'plan started (cloud)',
  data: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** Run-section event pair helpers: one timestamp step apart, inside the gap window. */
const runStart = (overrides: Partial<FeedEvent> & { id: string; createdAt: string }): FeedEvent =>
  baseEvent({
    type: 'lifecycle',
    message: 'plan started (cloud)',
    data: { run_id: 'run_abc', mode: 'cloud' },
    ...overrides,
  });

const runFinish = (overrides: Partial<FeedEvent> & { id: string; createdAt: string }): FeedEvent =>
  baseEvent({
    type: 'lifecycle',
    message: 'plan finished',
    data: { run_id: 'run_abc' },
    ...overrides,
  });

describe('EventGrouper', () => {
  it('reads run_id from parsed event data', () => {
    const grouper = new EventGrouper();
    const event = baseEvent({
      data: { run_id: 'run_abc', mode: 'cloud' },
    });
    const sections = grouper.group([event]);
    expect(sections[0]?.runId).toBe('run_abc');
  });

  it('does not mutate input event rows (CR-197)', () => {
    const grouper = new EventGrouper();
    const event = baseEvent({
      data: { run_id: 'run_abc', mode: 'cloud' },
    });
    const snapshot = structuredClone(event);
    grouper.group([event], new Map([['node_1', 'plan']]));
    expect(event).toEqual(snapshot);
  });
});

describe('coded run sections (Phase 4: code-first boundaries)', () => {
  const T0 = '2026-01-01T00:00:00.000Z';
  const T1 = '2026-01-01T00:00:01.000Z';

  it('opens a run section by code even when the message never says "started"', () => {
    const sections = new EventGrouper().group([
      runStart({
        id: 'ev_1',
        createdAt: T0,
        message: 'launching the agent work', // no "started" substring on purpose
        code: EVENT_CODE.AGENT_RUN_STARTED,
      }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.runId).toBe('run_abc');
    expect(sections[0]?.mode).toBe('cloud');
    expect(sections[0]?.active).toBe(true);
  });

  it('closes a coded run section on agent_run.finished', () => {
    const sections = new EventGrouper().group([
      runStart({ id: 'ev_1', createdAt: T0, code: EVENT_CODE.AGENT_RUN_STARTED }),
      runFinish({
        id: 'ev_2',
        createdAt: T1,
        code: EVENT_CODE.AGENT_RUN_FINISHED,
        data: { run_id: 'run_abc', durationMs: 1200, tokens: 42 },
      }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.active).toBe(false);
    expect(sections[0]?.finished?.durationMs).toBe(1200);
    expect(sections[0]?.finished?.tokens).toBe(42);
  });

  it('closes a coded run section on agent_run.errored through the error branch', () => {
    const sections = new EventGrouper().group([
      runStart({ id: 'ev_1', createdAt: T0, code: EVENT_CODE.AGENT_RUN_STARTED }),
      baseEvent({
        id: 'ev_2',
        type: 'error',
        message: 'run ended with failed',
        code: EVENT_CODE.AGENT_RUN_ERRORED,
        data: { run_id: 'run_abc' },
        createdAt: T1,
      }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.active).toBe(false);
    expect(sections[0]?.finished).toBeUndefined();
  });

  it('groups by the activityGroup column on coded rows without a data stamp', () => {
    const sections = new EventGrouper().group([
      baseEvent({
        id: 'ev_1',
        message: 'worktree ready',
        code: EVENT_CODE.WORKTREE_READY,
        activityGroup: ACTIVITY_GROUP.WORKTREE,
        data: { nodeKey: 'build' },
      }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('Worktree related');
  });

  it('falls back to the data.activityGroup key on pre-code rows (column absent)', () => {
    const sections = new EventGrouper().group([
      baseEvent({
        id: 'ev_1',
        message: 'setting up worktree…',
        code: null,
        data: { nodeKey: 'build', activityGroup: ACTIVITY_GROUP.WORKTREE },
      }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('Worktree related');
  });

  it('keeps the message-regex boundaries for pre-code rows (fallback contract)', () => {
    const sections = new EventGrouper().group([
      runStart({ id: 'ev_1', createdAt: T0 }), // no code — legacy regex path
      runFinish({
        id: 'ev_2',
        createdAt: T1,
        data: { run_id: 'run_abc', durationMs: 50 },
      }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('plan');
    expect(sections[0]?.active).toBe(false);
    expect(sections[0]?.finished?.durationMs).toBe(50);
  });
});

describe('activity groups', () => {
  const worktreeEvent = (id: string, message: string, createdAt: string, nodeId = 'node_1'): FeedEvent =>
    baseEvent({
      id,
      nodeId,
      type: 'lifecycle',
      message,
      data: { nodeKey: 'build', activityGroup: ACTIVITY_GROUP.WORKTREE },
      createdAt,
    });

  it('keeps worktree setup and creation in one section despite a long gap', () => {
    const sections = new EventGrouper().group(
      [
        worktreeEvent('ev_1', 'setting up worktree (branch fix)…', '2026-01-01T00:00:00.000Z'),
        worktreeEvent('ev_2', 'worktree created at /w (branch fix)', '2026-01-01T00:05:00.000Z'),
      ],
      new Map([['node_1', 'build']])
    );

    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('Worktree related');
    expect(sections[0]?.nodeKey).toBe('build');
    expect(sections[0]?.items.map(item => (item.kind === 'event' ? item.event.id : item.kind))).toEqual([
      'ev_1',
      'ev_2',
    ]);
  });

  it('does not merge worktree activity from different nodes', () => {
    const sections = new EventGrouper().group([
      worktreeEvent('ev_1', 'setting up worktree…', '2026-01-01T00:00:00.000Z', 'node_1'),
      worktreeEvent('ev_2', 'setting up worktree…', '2026-01-01T00:00:01.000Z', 'node_2'),
    ]);

    expect(sections).toHaveLength(2);
    expect(sections[0]?.key).not.toBe(sections[1]?.key);
  });

  it('leaves untagged lifecycle events on the legacy path', () => {
    const sections = new EventGrouper().group([
      baseEvent({ id: 'ev_1', data: { nodeKey: 'build' } }),
      baseEvent({ id: 'ev_2', data: { nodeKey: 'build' } }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('flow activity');
  });
});

describe('flowEventNodeKeys', () => {
  it('returns nodeKey from flow-level event data', () => {
    const keys = flowEventNodeKeys(baseEvent({ data: { nodeKey: 'pipeline_gate' } }));
    expect(keys).toEqual(['pipeline_gate']);
  });
});
