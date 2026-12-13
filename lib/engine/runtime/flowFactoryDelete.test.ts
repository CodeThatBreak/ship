import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../db/app');
const { FlowFactory } = await import('./flowFactory');
import type { NodeStore } from './nodeStore';
const { deleteFlowChildRows } = await import('./flowFactory/utils/flowChildDeletes');

const now = () => new Date().toISOString();

const seedFlowTree = async (flowId: string): Promise<{ nodeId: string; hookId: string }> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`,
    'generic',
    `TST-${flowId}`,
    'flow delete test',
    'open',
    'task',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    `task_${flowId}`,
    'flow delete test',
    'active',
    now(),
    now()
  );
  const nodeId = `node_${flowId}`;
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    nodeId,
    flowId,
    'plan',
    'plan',
    'pending',
    now(),
    now()
  );
  const hookId = `hk_${flowId}`;
  await testRun(
    `INSERT INTO hooks (id, flow_id, node_key, secret, created_at) VALUES ($1,$2,$3,$4,$5)`,
    hookId,
    flowId,
    'wait1',
    'whsec_test',
    now()
  );
  await testRun(`INSERT INTO hook_deliveries (hook_id, webhook_id, created_at) VALUES ($1,$2,$3)`, hookId, 'msg_1', now());
  await testRun(
    `INSERT INTO runs (id, flow_id, node_id, agent_ref, run_ref, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    `run_${flowId}`,
    flowId,
    nodeId,
    'agt_test',
    `runref_${flowId}`,
    'finished',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO jobs (id, kind, flow_id, status, run_at, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `job_${flowId}`,
    'flow_start',
    flowId,
    'queued',
    now(),
    now(),
    now()
  );
  return { nodeId, hookId };
};

describe('flow deletion — jobs and legacy deliveries (T25)', () => {
  beforeAll(resetTestDatabase);

  it('deleteFlowChildRows removes jobs and deliveries before the hooks', async () => {
    const flowId = 'flw_child_del';
    const { hookId } = await seedFlowTree(flowId);

    await db.transaction(async tx => {
      await deleteFlowChildRows(tx, flowId);
    });

    expect(await db.prisma.job.count({ where: { flowId } })).toBe(0);
    expect(await db.prisma.hookDelivery.count({ where: { hookId } })).toBe(0);
    expect(await db.prisma.hook.count({ where: { flowId } })).toBe(0);
    expect(await db.prisma.run.count({ where: { flowId } })).toBe(0);
    expect(await db.prisma.node.count({ where: { flowId } })).toBe(0);
  });

  it('FlowFactory.deleteFlow succeeds with a queued job, hook and delivery — and touches no other flow', async () => {
    const flowId = 'flw_delete_full';
    const { hookId } = await seedFlowTree(flowId);
    const other = await seedFlowTree('flw_delete_other');

    const factory = new FlowFactory(
      { start: vi.fn(async () => undefined), cancelNode: vi.fn(async () => undefined) },
      {} as NodeStore
    );
    await factory.deleteFlow(flowId);

    expect(await db.prisma.flow.count({ where: { id: flowId } })).toBe(0);
    expect(await db.prisma.job.count({ where: { flowId } })).toBe(0);
    expect(await db.prisma.hookDelivery.count({ where: { hookId } })).toBe(0);
    expect(await db.prisma.hook.count({ where: { flowId } })).toBe(0);
    expect(await db.prisma.run.count({ where: { flowId } })).toBe(0);

    // the other flow's tree is untouched
    expect(await db.prisma.flow.count({ where: { id: 'flw_delete_other' } })).toBe(1);
    expect(await db.prisma.job.count({ where: { flowId: 'flw_delete_other' } })).toBe(1);
    expect(await db.prisma.hookDelivery.count({ where: { hookId: other.hookId } })).toBe(1);
  });
});
