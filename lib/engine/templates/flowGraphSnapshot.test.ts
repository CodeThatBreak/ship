import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';
import { hydrateFlowTemplateGraph, serializeFlowTemplateGraph } from './flowGraphSnapshot';
import type { TemplateGraph } from '../types/template';

assignTestDatabase();

const { importTemplateYaml } = await import('./templateYaml');
const { templateStore } = await import('./templateStore');
const { flowGraphSnapshotBackfill } = await import('./flowGraphSnapshotBackfill');
const { flowEngine } = await import('../flowEngine');

const miniYaml = `
name: Snapshot test
trigger:
  type: manual
nodes:
  - key: plan
    type: builtin/plan
  - key: build
    type: builtin/build
edges:
  - [plan, build]
`;

describe('flow template graph snapshot (CR-065)', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('graphForFlow keeps edges from creation after the live template changes', async () => {
    const { id: templateId } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'snap' });
    const before = await templateStore.graph(templateId);
    expect(before?.edges).toEqual([{ from: 'plan', to: 'build', kind: 'next', label: null, condition: null }]);

    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_snap',
      'jira',
      'SNAP-1',
      'snap test',
      'open',
      'task',
      'P2'
    );
    const flowId = await flowEngine.create('task_snap', 'https://example.com/repo.git', 'snap flow', {
      templateId,
      autoStart: false,
    });

    await testRun(`DELETE FROM flow_template_edges WHERE template_id=$1`, templateId);

    const live = await templateStore.graph(templateId);
    expect(live?.edges).toEqual([]);
    const frozen = await templateStore.graphForFlow(flowId);
    expect(frozen?.edges).toEqual(before?.edges);
  });

  it('write-through: a snapshot-less legacy flow reads the live graph and persists it', async () => {
    const { id: templateId } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'wthrough' });
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_snap_wt',
      'jira',
      'SNAP-WT',
      'wthrough test',
      'open',
      'task',
      'P2'
    );
    const flowId = await flowEngine.create('task_snap_wt', 'https://example.com/repo.git', 'wthrough flow', {
      templateId,
      autoStart: false,
    });
    // fixture: revert the flow row to the pre-snapshot legacy state
    await testRun(`UPDATE flows SET template_graph=NULL WHERE id=$1`, flowId);

    const legacy = await templateStore.graphForFlow(flowId);
    expect(legacy?.edges).toEqual([{ from: 'plan', to: 'build', kind: 'next', label: null, condition: null }]);

    // the write-through persisted the snapshot
    const stored = await testGet<{ template_graph: unknown }>(`SELECT template_graph FROM flows WHERE id=$1`, flowId);
    expect(stored?.template_graph).not.toBeNull();
  });

  it('post-restructure immutability: after the write-through, a restructured template cannot reach the flow', async () => {
    const { id: templateId } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'immutable' });
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_snap_imm',
      'jira',
      'SNAP-IMM',
      'immutable test',
      'open',
      'task',
      'P2'
    );
    const flowId = await flowEngine.create('task_snap_imm', 'https://example.com/repo.git', 'immutable flow', {
      templateId,
      autoStart: false,
    });
    // fixture: legacy state, then one write-through read that freezes the graph
    await testRun(`UPDATE flows SET template_graph=NULL WHERE id=$1`, flowId);
    const frozen = await templateStore.graphForFlow(flowId);
    expect(frozen?.edges).toEqual([{ from: 'plan', to: 'build', kind: 'next', label: null, condition: null }]);

    // restructure the live template AFTER the snapshot landed
    await testRun(`DELETE FROM flow_template_edges WHERE template_id=$1`, templateId);
    const live = await templateStore.graph(templateId);
    expect(live?.edges).toEqual([]);

    // the flow still runs the graph it froze at the write-through read
    const after = await templateStore.graphForFlow(flowId);
    expect(after?.edges).toEqual(frozen?.edges);
  });

  it('round-trips serialize/hydrate with byKey', async () => {
    const graph: TemplateGraph = {
      templateId: 'tpl_x',
      version: 1,
      flowTrigger: { type: 'manual' },
      nodes: [
        {
          key: 'a',
          defKey: 'plan',
          nodeTemplateId: 'nt_plan',
          catalogKind: 'plan',
          label: 'Plan',
          joinMode: 'all',
          config: {},
          trigger: { type: 'manual' },
          inputMap: {},
        },
      ],
      edges: [],
      byKey: new Map(),
    };
    const node = graph.nodes[0];
    if (!node) throw new Error('expected node');
    graph.byKey.set('a', node);
    const hydrated = hydrateFlowTemplateGraph(serializeFlowTemplateGraph(graph));
    expect(hydrated?.templateId).toBe('tpl_x');
    expect(hydrated?.byKey.get('a')?.catalogKind).toBe('plan');
  });

  it('backfillFlowGraphSnapshots persists legacy rows and is one-shot per process', async () => {
    const { id: templateId } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'backfill' });
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_snap_bf',
      'jira',
      'SNAP-BF',
      'backfill test',
      'open',
      'task',
      'P2'
    );
    const flowId = await flowEngine.create('task_snap_bf', 'https://example.com/repo.git', 'backfill flow', {
      templateId,
      autoStart: false,
    });
    await testRun(`UPDATE flows SET template_graph=NULL WHERE id=$1`, flowId);

    await flowGraphSnapshotBackfill.backfillFlowGraphSnapshots();
    const stored = await testGet<{ template_graph: unknown }>(`SELECT template_graph FROM flows WHERE id=$1`, flowId);
    expect(stored?.template_graph).not.toBeNull();

    // the once-guard: a second call is a no-op even for a row that lost its
    // snapshot again (it keeps the live-template fallback until the next
    // process start retries)
    await testRun(`UPDATE flows SET template_graph=NULL WHERE id=$1`, flowId);
    await flowGraphSnapshotBackfill.backfillFlowGraphSnapshots();
    const after = await testGet<{ template_graph: unknown }>(`SELECT template_graph FROM flows WHERE id=$1`, flowId);
    expect(after?.template_graph).toBeNull();
  });
});
