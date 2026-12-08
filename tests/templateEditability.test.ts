/**
 * Template editability with active flows (flow-lifecycle plan Stage 2.2):
 * the save-time running-flow guard is gone — flows run the graph snapshot
 * taken at creation, so structural template edits succeed while flows are
 * active and apply to new flows only. The editor payload reports
 * `activeFlows` for the informed-save banner.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from './helpers/testDatabase';

assignTestDatabase();

const { importTemplateYaml } = await import('../lib/engine/templates/templateYaml');
const { templateStore } = await import('../lib/engine/templates/templateStore');
const { flowEngine } = await import('../lib/engine/flowEngine');

const miniYaml = `
name: Editability test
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

const restructuredPatch = {
  nodes: [
    { key: 'plan', nodeTemplateId: 'nt_plan', label: 'Renamed plan', trigger: { type: 'manual' } },
    { key: 'build', nodeTemplateId: 'nt_build', trigger: { type: 'manual' } },
  ],
  edges: [{ from: 'plan', to: 'build', kind: 'next' as const }],
};

/** Seed a task + an active flow on the template (flow status defaults to
 *  `active` at creation — the guard's old subject). */
const seedActiveFlow = async (templateId: string, tag: string): Promise<string> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${tag}`,
    'jira',
    tag.toUpperCase(),
    `${tag} test`,
    'open',
    'task',
    'P2'
  );
  return flowEngine.create(`task_${tag}`, 'https://example.com/repo.git', `${tag} flow`, {
    templateId,
    autoStart: false,
  });
};

const planLabelOf = async (templateId: string): Promise<string | null> => {
  const row = await testGet<{ label: string | null }>(
    `SELECT label FROM flow_template_nodes WHERE template_id=$1 AND node_key='plan'`,
    templateId
  );
  return row?.label ?? null;
};

beforeAll(resetTestDatabase);

describe('template edits with active flows (flow-lifecycle plan §2.2)', () => {
  it('a structural save succeeds while a flow is active on the template', async () => {
    const { id: templateId } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'editable' });
    const flowId = await seedActiveFlow(templateId, 'edit_active');
    expect(await testGet<{ status: string }>(`SELECT status FROM flows WHERE id=$1`, flowId)).toMatchObject({
      status: 'active',
    });

    // the old guard threw ConflictError here — now the save proceeds: the
    // active flow keeps its creation snapshot, new flows get the new graph
    await templateStore.update(templateId, restructuredPatch);

    expect(await planLabelOf(templateId)).toBe('Renamed plan');
    // the running flow is untouched: its snapshot still carries the
    // pre-edit graph (no "Renamed plan" leaks into it)
    const frozen = await templateStore.graphForFlow(flowId);
    expect(frozen?.nodes.find(n => n.key === 'plan')?.label).not.toBe('Renamed plan');
  });

  it('a meta-only save also succeeds with active flows', async () => {
    const { id: templateId } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'meta' });
    await seedActiveFlow(templateId, 'edit_meta');

    await templateStore.update(templateId, { name: 'Meta only rename' });

    const tpl = await templateStore.flowTemplate(templateId);
    expect(tpl?.name).toBe('Meta only rename');
  });

  it('editorPayload carries the active-flow count for the banner', async () => {
    const { id: withFlow } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'counted' });
    const { id: withoutFlow } = await importTemplateYaml(templateStore, miniYaml, { namePrefix: 'uncounted' });
    await seedActiveFlow(withFlow, 'edit_count');

    const counted = await templateStore.editorPayload(withFlow);
    expect(counted?.activeFlows).toBe(1);

    const uncounted = await templateStore.editorPayload(withoutFlow);
    expect(uncounted?.activeFlows).toBe(0);
  });
});
