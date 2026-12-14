import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);
const { ScriptTemplateNode } = await import('./scriptNode');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';

const now = () => new Date().toISOString();

const CATALOG = {
  id: 'nt_script_hardening',
  name: 'Script',
  description: null,
  config: { runtime: 'shell', cwd: 'repo' },
};

const INSTANCE_SCHEMA = {
  type: 'object',
  properties: { total: { type: 'number' } },
  required: ['total'],
};

async function seedScriptNode(
  index: number
): Promise<{ flowId: string; nodeId: string; ctx: FlowCtx; nodeKey: string }> {
  const taskId = `task_script_hardening_${index}`;
  const flowId = `flw_script_hardening_${index}`;
  const nodeId = `node_script_hardening_${index}`;
  const nodeKey = `script_hardening_${index}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    taskId,
    'generic',
    `SCR-H${index}`,
    'script hardening',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    taskId,
    'script hardening',
    'active',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    nodeId,
    flowId,
    nodeKey,
    'script',
    'running',
    now(),
    now()
  );
  const ctx = {
    flow: {
      id: flowId,
      taskId,
      name: 'script hardening',
      status: 'active',
      executionMode: 'cloud',
      createdAt: now(),
      updatedAt: now(),
    },
    task: {
      id: taskId,
      type: 'generic',
      key: `SCR-H${index}`,
      summary: 'script hardening',
      fields: {},
      status: 'open',
      issueType: 'task',
      priority: 'P2',
    },
    repo: { localPath: process.cwd(), cloudUrl: null },
  } as unknown as FlowCtx;
  return { flowId, nodeId, ctx, nodeKey };
}

describe('ScriptTemplateNode — output hardening (T28)', () => {
  it('a chatty stdout past the process cap fails bounded (typed, no huge reply)', async () => {
    const seeded = await seedScriptNode(1);
    const node = new ScriptTemplateNode(CATALOG, seeded.nodeKey);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        runtime: 'shell',
        cwd: 'repo',
        script: `head -c 2000000 /dev/zero | tr '\\0' 'x'; printf '%s' '{"total":1}' > "$DEVFLOW_OUTPUT"`,
        output_schema: INSTANCE_SCHEMA,
      }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('exceeded');
    expect((outcome.reply ?? '').length).toBeLessThan(2_000);
  });

  it('an oversized $DEVFLOW_OUTPUT file fails typed instead of being stored (parsed JSON is never truncated)', async () => {
    const seeded = await seedScriptNode(2);
    const node = new ScriptTemplateNode(CATALOG, seeded.nodeKey);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        runtime: 'shell',
        cwd: 'repo',
        script: `head -c 2000000 /dev/zero | tr '\\0' 'x' > "$DEVFLOW_OUTPUT"`,
        output_schema: INSTANCE_SCHEMA,
      }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('1048576-byte cap');
    expect((outcome.reply ?? '').length).toBeLessThan(2_000);
  });

  it('the timeout message names the effective timeout', async () => {
    const seeded = await seedScriptNode(3);
    const node = new ScriptTemplateNode(CATALOG, seeded.nodeKey);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        runtime: 'shell',
        cwd: 'repo',
        script: 'sleep 10',
        timeout_ms: 300,
        output_schema: INSTANCE_SCHEMA,
      }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('exceeded the 300ms timeout');
  });
});
