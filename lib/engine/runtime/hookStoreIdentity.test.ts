import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../db/app');
const { hookStore } = await import('./hookStore');
const { importTemplateYaml } = await import('../templates/templateYaml');
const { templateStore } = await import('../templates/templateStore');

const miniYaml = `
name: Hook identity test
trigger:
  type: manual
nodes:
  - key: plan
    type: builtin/plan
edges: []
`;

const now = () => new Date().toISOString();

const seedFlow = async (flowId: string): Promise<void> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`,
    'generic',
    `TST-${flowId}`,
    'hook identity test',
    'open',
    'task',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    `task_${flowId}`,
    'hook identity test',
    'active',
    now(),
    now()
  );
};

describe('HookStore identity — concurrent provisioning (T25)', () => {
  beforeAll(resetTestDatabase);

  it('concurrent ensureForNode produces exactly one hook per (flow, nodeKey)', async () => {
    const flowId = 'flw_hook_conc';
    await seedFlow(flowId);

    const hooks = await Promise.all([
      hookStore.ensureForNode(flowId, 'wait1'),
      hookStore.ensureForNode(flowId, 'wait1'),
      hookStore.ensureForNode(flowId, 'wait1'),
      hookStore.ensureForNode(flowId, 'wait1'),
      hookStore.ensureForNode(flowId, 'wait1'),
    ]);
    expect(new Set(hooks.map(h => h.id)).size).toBe(1);
    expect(await db.prisma.hook.count({ where: { flowId, nodeKey: 'wait1' } })).toBe(1);

    // a different node on the same flow still gets its own hook
    const other = await hookStore.ensureForNode(flowId, 'wait2');
    expect(other.id).not.toBe(hooks[0]?.id);
    expect(await db.prisma.hook.count({ where: { flowId } })).toBe(2);
  });

  it('concurrent syncTemplate produces exactly one hook per template', async () => {
    const { id } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'hook-identity' });

    await Promise.all([
      hookStore.syncTemplate(id),
      hookStore.syncTemplate(id),
      hookStore.syncTemplate(id),
      hookStore.syncTemplate(id),
      hookStore.syncTemplate(id),
    ]);
    expect(await db.prisma.hook.count({ where: { templateId: id } })).toBe(1);
  });

  it('concurrent syncTemplate inside caller transactions converges on one hook', async () => {
    const { id } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'hook-identity-tx' });

    await Promise.all([
      db.transaction(async tx => {
        await hookStore.syncTemplate(id, tx);
      }),
      db.transaction(async tx => {
        await hookStore.syncTemplate(id, tx);
      }),
      db.transaction(async tx => {
        await hookStore.syncTemplate(id, tx);
      }),
    ]);
    expect(await db.prisma.hook.count({ where: { templateId: id } })).toBe(1);
    expect(await hookStore.hookForTemplate(id)).toBeTruthy();
  });
});
