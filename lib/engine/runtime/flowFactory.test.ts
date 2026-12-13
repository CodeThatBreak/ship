import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LARGE_TRANSACTION_BUDGET } from '../../db/constants/dbTimeouts';
import { NotFoundError } from '../../errors';
import type { FlowFactoryHost } from './flowEngineHost';
import type { NodeStore } from './nodeStore';
import type { RemovalTarget } from './worktreeLifecycle/types/removalTarget';

const flowFindUnique = vi.hoisted(() => vi.fn());
const flowDeleteMany = vi.hoisted(() => vi.fn());
const nodeFindMany = vi.hoisted(() => vi.fn());
const transaction = vi.hoisted(() => vi.fn());
const journalFlowWorktreeRemoval = vi.hoisted(() => vi.fn());
const runJournaledRemovals = vi.hoisted(() => vi.fn());
const destroyFlowSandboxes = vi.hoisted(() => vi.fn());
const deleteFlowChildRows = vi.hoisted(() => vi.fn());

vi.mock('../../db/app', () => ({
  db: {
    prisma: {
      flow: { findUnique: flowFindUnique, deleteMany: flowDeleteMany },
      node: { findMany: nodeFindMany },
    },
    transaction,
  },
}));

vi.mock('../nodes/registry', () => ({
  nodeRegistry: { entryKey: () => 'start' },
}));

vi.mock('../templates/templateStore', () => ({
  NO_TASK_TYPE: '__none__',
  SDLC_TEMPLATE_ID: 'tpl_sdlc',
  templateStore: {
    graph: vi.fn(async () => null),
    flowTemplate: vi.fn(async () => null),
    persistFlowGraphSnapshot: vi.fn(async () => undefined),
  },
}));

vi.mock('./worktreeLifecycle', () => ({
  worktreeManager: { journalFlowWorktreeRemoval, runJournaledRemovals },
}));

vi.mock('./sandboxes/sandboxRuntime', () => ({
  sandboxManager: { destroyFlowSandboxes },
}));

vi.mock('./flowFactory/utils/flowChildDeletes', () => ({
  deleteFlowChildRows,
}));

import { FlowFactory } from './flowFactory';

const txStub = { flow: { deleteMany: flowDeleteMany } };
const makeFactory = (host: FlowFactoryHost): FlowFactory => new FlowFactory(host, {} as NodeStore);

/** Wire the db mocks so a delete runs through, recording the call order. */
const order: string[] = [];
const wireHappyPath = (target: RemovalTarget | null): void => {
  order.length = 0;
  flowFindUnique.mockResolvedValue({ id: 'flow_1' });
  nodeFindMany.mockResolvedValue([]);
  journalFlowWorktreeRemoval.mockImplementation(async () => {
    order.push('journal');
    return target;
  });
  deleteFlowChildRows.mockImplementation(async () => {
    order.push('delete-children');
  });
  flowDeleteMany.mockImplementation(async () => {
    order.push('delete-flow');
  });
  transaction.mockImplementation(async (fn: (tx: typeof txStub) => Promise<void>) => fn(txStub));
  runJournaledRemovals.mockImplementation(() => {
    order.push('run');
  });
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('FlowFactory.deleteFlow (deferred worktree removal)', () => {
  it('journals the removal before the row delete and runs it detached after', async () => {
    const target: RemovalTarget = {
      flowId: 'flow_1',
      repoPath: '/hub',
      wtPath: '/ws/worktrees/flow_1',
      branch: 'mr/x',
      deleteBranch: false,
      reason: 'flow deleted',
      recordId: 'wtrem_1',
    };
    wireHappyPath(target);

    await makeFactory({ start: vi.fn(), cancelNode: vi.fn() }).deleteFlow('flow_1');

    expect(order).toEqual(['journal', 'delete-children', 'delete-flow', 'run']);
    expect(journalFlowWorktreeRemoval).toHaveBeenCalledWith('flow_1', { reason: 'flow deleted' });
    // T26/DF-13: the child-row delete runs under the large-transaction budget
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), undefined, LARGE_TRANSACTION_BUDGET);
    expect(runJournaledRemovals).toHaveBeenCalledWith([target]);
    expect(destroyFlowSandboxes).toHaveBeenCalledWith('flow_1', { reason: 'flow deleted' });
  });

  it('a flow without a worktree journals nothing and runs nothing', async () => {
    wireHappyPath(null);

    await makeFactory({ start: vi.fn(), cancelNode: vi.fn() }).deleteFlow('flow_1');

    expect(order).toEqual(['journal', 'delete-children', 'delete-flow', 'run']);
    expect(runJournaledRemovals).toHaveBeenCalledWith([]);
  });

  it('cancels active running/waiting nodes before journaling', async () => {
    wireHappyPath(null);
    nodeFindMany.mockResolvedValue([{ nodeKey: 'build' }, { nodeKey: 'pipeline' }]);
    const cancelNode = vi.fn(async (_flowId: string, nodeKey: string) => {
      order.push(`cancel:${nodeKey}`);
    });

    await makeFactory({ start: vi.fn(), cancelNode }).deleteFlow('flow_1');

    expect(order.slice(0, 3)).toEqual(['cancel:build', 'cancel:pipeline', 'journal']);
  });

  it('throws NotFoundError for a missing flow and touches nothing', async () => {
    flowFindUnique.mockResolvedValue(null);

    await expect(
      makeFactory({ start: vi.fn(), cancelNode: vi.fn() }).deleteFlow('flow_missing')
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(journalFlowWorktreeRemoval).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(runJournaledRemovals).not.toHaveBeenCalled();
  });
});
