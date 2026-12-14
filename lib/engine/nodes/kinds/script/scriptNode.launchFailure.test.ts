import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

const captured = vi.hoisted(() => ({ outPath: '' }));

// Simulates execa's launch-failure/overflow throw AFTER the child managed to
// create the $DEVFLOW_OUTPUT file (the maxBuffer-throw shape): the node's
// finally must still remove the temp file (T28).
const execaMock = vi.hoisted(() =>
  vi.fn(async (_file: string, _args: string[], opts: Record<string, unknown>) => {
    const env = opts.env as Record<string, string>;
    captured.outPath = env.DEVFLOW_OUTPUT ?? '';
    const fs = await import('node:fs');
    fs.writeFileSync(captured.outPath, '{"partial":true}');
    const err = new Error('spawn devflow-missing ENOENT') as Error & { code?: string };
    err.code = 'ENOENT';
    throw err;
  })
);

vi.mock('execa', () => ({ execa: execaMock }));

beforeAll(resetTestDatabase);
const { ScriptTemplateNode } = await import('./scriptNode');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import { existsSync } from 'node:fs';

const now = () => new Date().toISOString();

describe('ScriptTemplateNode — launch failure cleanup (T28)', () => {
  it('a launch failure fails the node and removes the $DEVFLOW_OUTPUT temp file', async () => {
    const index = 1;
    const taskId = `task_script_launch_${index}`;
    const flowId = `flw_script_launch_${index}`;
    const nodeId = `node_script_launch_${index}`;
    const nodeKey = `script_launch_${index}`;
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      taskId,
      'generic',
      'SCR-L1',
      'script launch failure',
      'open',
      'story',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId,
      taskId,
      'script launch failure',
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
        name: 'script launch failure',
        status: 'active',
        executionMode: 'cloud',
        createdAt: now(),
        updatedAt: now(),
      },
      task: {
        id: taskId,
        type: 'generic',
        key: 'SCR-L1',
        summary: 'script launch failure',
        fields: {},
        status: 'open',
        issueType: 'task',
        priority: 'P2',
      },
      repo: { localPath: process.cwd(), cloudUrl: null },
    } as unknown as FlowCtx;

    const node = new ScriptTemplateNode(
      { id: 'nt_script_launch', name: 'Script', description: null, config: { runtime: 'shell', cwd: 'repo' } },
      nodeKey
    );
    const outcome = await node.run(
      ctx,
      {},
      { runtime: 'shell', cwd: 'repo', script: 'true', output_schema: { type: 'object' } }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('failed to launch');
    expect(captured.outPath).toContain('devflow-out-');
    expect(existsSync(captured.outPath)).toBe(false);
  });
});
