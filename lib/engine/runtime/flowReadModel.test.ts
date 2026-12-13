/**
 * FlowReadModel.get: artifact rows omit bodies for lazy fetch via
 * GET /api/artifacts/:id, and a node's artifacts load in one batched query.
 */
import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../db/app');
const { FlowReadModel } = await import('./flowReadModel');
const { WaitStore } = await import('./waits/waitStore');
const { engineParts } = await import('@/lib/composition/container');

const now = () => new Date().toISOString();

describe('FlowReadModel.get', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('returns artifact metadata without content bodies in one batched query', async () => {
    const taskId = 'task_rm';
    const flowId = 'flw_rm';
    const nodeId = 'node_1';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      taskId,
      'generic',
      'RM-1',
      'read model',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId,
      taskId,
      'read model',
      'active',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      nodeId,
      flowId,
      'plan',
      'plan',
      'done',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO artifacts (id, node_id, flow_id, kind, version, content, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      'art_1',
      nodeId,
      flowId,
      'plan',
      1,
      '# Large plan body',
      'draft',
      now()
    );

    const host = {
      nodeStatus: async () => '',
      setNodeStatus: async () => false,
      claimNode: async () => 'attempt',
      bg: () => {},
      nodeConfigFor: async () => ({}),
      chainBusy: async () => false,
      startNodeStage: async () => {},
    };
    const waits = new WaitStore(host, engineParts.events);
    const readModel = new FlowReadModel(waits);

    const artifactFindMany = vi.spyOn(db.prisma.artifact, 'findMany');

    const snapshot = await readModel.get(flowId);
    expect(snapshot).not.toBeNull();

    const planNode = snapshot?.nodes.find(n => n.nodeKey === 'plan');
    expect(planNode?.artifacts[0]?.id).toBe('art_1');
    expect(planNode?.artifacts[0]).not.toHaveProperty('content');
    expect(planNode?.trigger?.type).toBe('manual');

    /** A Prisma `findMany` whose `where` carries an `IN` filter = one batched query. */
    const batchedInWhere = (args: unknown): boolean => {
      const where = (args as { where?: Record<string, unknown> } | undefined)?.where;
      return Object.values(where ?? {}).some(v => typeof v === 'object' && v !== null && 'in' in v);
    };
    expect(artifactFindMany.mock.calls.some(c => batchedInWhere(c[0]))).toBe(true);

    artifactFindMany.mockRestore();
  });

  it('list() is bounded and paginable, newest-updated first (T24)', async () => {
    const host = {
      nodeStatus: async () => '',
      setNodeStatus: async () => false,
      claimNode: async () => 'attempt',
      bg: () => {},
      nodeConfigFor: async () => ({}),
      chainBusy: async () => false,
      startNodeStage: async () => {},
    };
    const readModel = new FlowReadModel(new WaitStore(host, engineParts.events));

    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_rm_list',
      'generic',
      'RM-LIST',
      'read model list',
      'open',
      'task',
      'P2'
    );
    // far-future updated_at values so the seeded rows sort deterministically
    // ahead of the rows earlier tests in this file inserted with real now()
    const seeded: Array<[string, string]> = [
      ['flw_rm_list_new', '2099-01-03T00:00:00Z'],
      ['flw_rm_list_mid', '2099-01-02T00:00:00Z'],
      ['flw_rm_list_old', '2099-01-01T00:00:00Z'],
    ];
    for (const [flowId, updatedAt] of seeded) {
      await testRun(
        `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        flowId,
        'task_rm_list',
        flowId,
        'active',
        updatedAt,
        updatedAt
      );
    }

    const firstPage = await readModel.list({ take: 2 });
    expect(firstPage.map(f => f.id)).toEqual(['flw_rm_list_new', 'flw_rm_list_mid']);

    const secondPage = await readModel.list({ take: 2, skip: 2 });
    expect(secondPage.map(f => f.id)).not.toContain('flw_rm_list_new');
    expect(secondPage.map(f => f.id)).not.toContain('flw_rm_list_mid');
    expect(secondPage.length).toBeGreaterThan(0);

    const defaultPage = await readModel.list();
    expect(defaultPage[0]?.id).toBe('flw_rm_list_new');
  });

  it("exposes the node trigger's approval gate (waitForApproval) from the graph snapshot", async () => {
    const taskId = 'task_rm_gate';
    const flowId = 'flw_rm_gate';
    const graph = {
      templateId: 'tpl_rm_gate',
      version: 1,
      flowTrigger: { type: 'manual' },
      nodes: [
        {
          key: 'probe',
          defKey: 'nt_st_summarize',
          nodeTemplateId: 'nt_st_summarize',
          catalogKind: 'builtin',
          label: 'Probe',
          joinMode: 'all',
          config: {},
          trigger: { type: 'auto', wait_for_approval: true },
          inputMap: {},
        },
      ],
      edges: [],
    };
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      taskId,
      'generic',
      'RM-GATE',
      'read model gate',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, template_graph, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      flowId,
      taskId,
      'read model gate',
      'active',
      JSON.stringify(graph),
      now(),
      now()
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'node_rm_gate',
      flowId,
      'probe',
      'nt_st_summarize',
      'done',
      now(),
      now()
    );

    const host = {
      nodeStatus: async () => '',
      setNodeStatus: async () => false,
      claimNode: async () => 'attempt',
      bg: () => {},
      nodeConfigFor: async () => ({}),
      chainBusy: async () => false,
      startNodeStage: async () => {},
    };
    const waits = new WaitStore(host, engineParts.events);
    const readModel = new FlowReadModel(waits);

    const snapshot = await readModel.get(flowId);
    expect(snapshot?.nodes[0]?.trigger).toEqual({
      type: 'auto',
      waitForApproval: true,
    });
  });
});
