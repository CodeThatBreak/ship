/**
 * Parallel flow creation against the test DB (T26/DF-02, DF-13): N >= the pg
 * pool size (default max 10) concurrent `FlowFactory.create` calls each open
 * an interactive transaction that reads settings (appLayerConfig) and
 * provisions webhook hooks inside the tx. If any of those reads went to the
 * pool instead of the tx client, the creates would starve the pool and abort
 * on maxWait/timeout; threaded correctly they all land.
 */
import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../db/app');
const { FlowFactory } = await import('./flowFactory');
const { NodeStore } = await import('./nodeStore');
const { SDLC_TEMPLATE_ID, templateStore } = await import('../templates/templateStore');
const { deleteFlowChildRows } = await import('./flowFactory/utils/flowChildDeletes');

describe('FlowFactory.create concurrency (T26)', () => {
  beforeAll(resetTestDatabase);

  it('creates 12 flows in parallel (>= pool size) with full node snapshots', { timeout: 120_000 }, async () => {
    const graph = await templateStore.graph(SDLC_TEMPLATE_ID);
    if (!graph) throw new Error('seeded SDLC template graph missing');
    const declaredType = typeof graph.flowTrigger.taskType === 'string' ? graph.flowTrigger.taskType : 'generic';

    const tag = db.uid('t26c_');
    const count = 12;
    const taskIds: string[] = [];
    for (let i = 0; i < count; i++) {
      const taskId = `task_${tag}${i}`;
      taskIds.push(taskId);
      await testRun(
        `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        taskId,
        declaredType,
        `T26-${tag}-${i}`,
        'flow creation concurrency',
        'open',
        'task',
        'P2'
      );
    }

    const factory = new FlowFactory(
      { start: vi.fn(async () => undefined), cancelNode: vi.fn(async () => undefined) },
      new NodeStore()
    );

    let flowIds: string[] = [];
    try {
      flowIds = await Promise.all(
        taskIds.map((taskId, i) => factory.create(taskId, 'https://example.com/repo.git', `conc-${i}`, {}))
      );

      expect(new Set(flowIds).size).toBe(count);
      expect(graph.nodes.length).toBeGreaterThan(0);
      for (const flowId of flowIds) {
        expect(await db.prisma.flow.count({ where: { id: flowId } })).toBe(1);
        expect(await db.prisma.node.count({ where: { flowId } })).toBe(graph.nodes.length);
      }
    } finally {
      // Best-effort cleanup with the delete core (no worktree/sandbox side
      // effects): child rows in FK-safe order, then the flows and tasks.
      if (flowIds.length) {
        await db.transaction(async tx => {
          for (const flowId of flowIds) {
            await deleteFlowChildRows(tx, flowId);
          }
          await tx.flow.deleteMany({ where: { id: { in: flowIds } } });
        });
      }
      await db.prisma.task.deleteMany({ where: { id: { in: taskIds } } });
    }
  });
});
