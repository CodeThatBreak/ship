import { beforeAll, describe, expect, it, vi } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';
import { ValidationError } from '../../errors';

assignTestDatabase();

const { importTemplateYaml } = await import('./templateYaml');
const { templateStore } = await import('./templateStore');
const { db } = await import('../../db/app');
const { hookStore } = await import('../runtime/hookStore');

const miniYaml = `
name: Draft save test
trigger:
  type: manual
nodes:
  - key: plan
    type: builtin/plan
edges: []
`;

describe('TemplateStore transactions', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('saveWithDrafts leaves no draft rows when update fails (CR-050)', async () => {
    const { id } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'save-drafts' });
    const before = await db.prisma.nodeTemplate.count({ where: { templateId: id } });

    const spy = vi.spyOn(templateStore, 'update').mockImplementation(() => {
      throw new ValidationError('simulated save failure');
    });
    try {
      await expect(() =>
        templateStore.saveWithDrafts(id, {
          nodes: [
            {
              key: 'agent1',
              nodeTemplateId: 'draft:1',
              trigger: { type: 'auto' },
            },
          ],
          edges: [],
          newNodeTemplates: [
            {
              draftId: 'draft:1',
              name: 'Inline agent',
              kind: 'agent',
              config: { prompt: 'hello' },
            },
          ],
        })
      ).rejects.toThrow('simulated save failure');
    } finally {
      spy.mockRestore();
    }

    const after = await db.prisma.nodeTemplate.count({ where: { templateId: id } });
    expect(after).toBe(before);
  });

  it('a failed template delete leaves the template and its webhook hook intact (T23)', async () => {
    const { id } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'delete-failure' });
    await hookStore.syncTemplate(id);
    const hookBefore = await hookStore.hookForTemplate(id);
    if (!hookBefore) throw new Error('fixture template has no hook');

    const spy = vi.spyOn(db, 'transaction').mockRejectedValueOnce(new Error('simulated tx failure'));
    try {
      await expect(templateStore.delete(id)).rejects.toThrow('simulated tx failure');
    } finally {
      spy.mockRestore();
    }

    expect(await db.prisma.flowTemplate.findUnique({ where: { id } })).not.toBeNull();
    const hookAfter = await hookStore.hookForTemplate(id);
    expect(hookAfter?.id).toBe(hookBefore.id);
  });

  it('a successful template delete also removes legacy hook deliveries (T25)', async () => {
    const { id } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'delete-deliveries' });
    await hookStore.syncTemplate(id);
    const hook = await hookStore.hookForTemplate(id);
    if (!hook) throw new Error('fixture template has no hook');
    // legacy delivery row (old deployments only — FK RESTRICT to hooks would
    // otherwise roll the whole delete back)
    await db.prisma.hookDelivery.create({
      data: { hookId: hook.id, webhookId: 'wh legacy', createdAt: new Date() },
    });

    await templateStore.delete(id);

    expect(await db.prisma.hookDelivery.count({ where: { hookId: hook.id } })).toBe(0);
    expect(await db.prisma.hook.count({ where: { templateId: id } })).toBe(0);
    expect(await db.prisma.flowTemplate.findUnique({ where: { id } })).toBeNull();
  });

  it('failed YAML import does not delete a reused pre-existing node template (CR-067)', async () => {
    const agentConfig = { prompt: 'reuse me', model: 'test' };
    const existing = await templateStore.ensureNodeTemplate({
      key: 'reuse_agent',
      name: 'Reuse agent',
      kind: 'agent',
      config: agentConfig,
    });
    expect(existing.created).toBe(true);

    const badYaml = `
name: Broken import
trigger:
  type: manual
nodes:
  - key: reuse_agent
    type: agent
    config:
      prompt: reuse me
      model: test
  - key: orphan
    type: agent
    config:
      prompt: x
edges:
  - [reuse_agent, missing_target]
`;

    await expect(() => importTemplateYaml(templateStore, badYaml, { namePrefix: 'cr067' })).rejects.toThrow();
    expect((await templateStore.nodeTemplate(existing.id))?.id).toBe(existing.id);
    expect(await db.prisma.flowTemplate.count({ where: { name: { startsWith: 'cr067. Broken import' } } })).toBe(0);
  });
});
