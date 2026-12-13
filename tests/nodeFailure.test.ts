import { describe, expect, it } from 'vitest';
import type { FeedEvent } from '@/components/chat/timeline';
import { latestNodeFailureEvent } from '@/components/flows/panels/utils/nodeFailure';
import type { Node } from '@/types/flow';

const node: Node = {
  id: 'node-1',
  nodeKey: 'ci',
  type: 'pipeline',
  status: 'failed',
  artifacts: [],
};

function event(overrides: Partial<FeedEvent>): FeedEvent {
  return {
    id: 'event-1',
    flowId: 'flow-1',
    nodeId: node.id,
    type: 'lifecycle',
    message: 'failed',
    data: null,
    createdAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

describe('latestNodeFailureEvent', () => {
  it('uses the latest node-scoped event with a readable message', () => {
    const latest = event({
      id: 'event-2',
      type: 'error',
      message: 'No merge request to watch',
      createdAt: '2026-11-29T10:01:00.000Z',
    });

    expect(
      latestNodeFailureEvent([event({}), event({ id: 'other', nodeId: 'node-2', message: 'unrelated' }), latest], node)
    ).toBe(latest);
  });

  it('ignores later non-failure activity such as config updates', () => {
    const failure = event({ type: 'error', message: 'Pipeline timed out' });
    const configUpdate = event({
      id: 'event-config',
      type: 'config_updated',
      message: 'ci config updated',
      createdAt: '2026-11-29T10:02:00.000Z',
    });

    expect(latestNodeFailureEvent([failure, configUpdate], node)).toBe(failure);
  });

  it('matches events addressed by node key when node id is absent', () => {
    const keyed = event({
      nodeId: null,
      data: { nodeKey: 'ci' },
      message: 'Pipeline timed out',
    });
    expect(latestNodeFailureEvent([keyed], node)).toBe(keyed);
  });

  it('returns null when no diagnostic event is available', () => {
    expect(latestNodeFailureEvent([], node)).toBeNull();
  });

  it('an error event outranks a newer lifecycle marker (the destroy marker never shadows the cause)', () => {
    const cause = event({ type: 'error', message: 'worktree setup failed (no space left on device)' });
    const newerLifecycle = event({
      id: 'event-destroy',
      type: 'lifecycle',
      message: 'sandbox destroyed (health check timed out)',
      createdAt: '2026-11-29T10:02:00.000Z',
    });

    expect(latestNodeFailureEvent([cause, newerLifecycle], node)).toBe(cause);
  });
});
