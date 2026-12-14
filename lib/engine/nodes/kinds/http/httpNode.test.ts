import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// The SSRF guard, faked at the seam the node imports: the allowlist check
// itself is real behavior (same deny message the T20 tests assert), a
// permitted request returns a canned JSON body — no network in tests.
vi.mock('../../../../net/ssrfGuard', () => ({
  guardedRequest: async (req: { url: string; allowlist: string[] }) => {
    const host = new URL(req.url).hostname;
    const allowed = req.allowlist.some(e => host === e || host.endsWith(`.${e}`));
    if (!allowed) {
      throw new Error(
        `hostname "${host}" is not on the http allowlist. Add it under Settings, then HTTP allowlist (default: deny)`
      );
    }
    return {
      status: 200,
      ok: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ total: 7 }),
    };
  },
}));

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);
const { db } = await import('../../../../db/app');
const { HttpTemplateNode } = await import('./httpNode');
import type { AgentRunResult } from '../../../ports/agentPort';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeRow } from '../../../../db/rows';

const now = () => new Date().toISOString();

describe('HttpTemplateNode.recover', () => {
  it('declines recovery with no side effects when the run finished offline', async () => {
    const taskId = 'task_http_recover';
    const flowId = 'flw_http_recover';
    const nodeId = 'node_http_recover';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      taskId,
      'generic',
      'HTTP-1',
      'http recover',
      'open',
      'story',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId,
      taskId,
      'http recover',
      'active',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      nodeId,
      flowId,
      'http_call',
      'http',
      'running',
      now(),
      now()
    );
    const ctx = {
      flow: {
        id: flowId,
        task_id: 'task_http_recover',
        name: 'http recover',
        status: 'active',
        execution_mode: 'cloud',
        created_at: now(),
        updated_at: now(),
      },
      task: {
        id: 'task_http_recover',
        type: 'generic',
        key: 'HTTP-1',
        summary: 'test',
        fields: {},
        status: 'open',
        issueType: 'story',
        priority: 'P2',
      },
    } as unknown as FlowCtx;
    const node = new HttpTemplateNode({
      id: 'http_call',
      name: 'HTTP',
      description: null,
      config: { url: 'https://example.com', method: 'GET' },
    });
    const nodeRow = await testGet<NodeRow>(`SELECT * FROM nodes WHERE id=$1`, nodeId);
    if (!nodeRow) throw new Error('missing node row');

    const ok = await node.recover(ctx, nodeRow, { status: 'finished' } satisfies AgentRunResult, 'server restarted');
    expect(ok).toMatchObject({ kind: 'manual' });

    const after = await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, nodeId);
    expect(after?.status).toBe('running');
    const errors = await testAll<{ type: string }>(`SELECT type FROM events WHERE node_id=$1`, nodeId);
    expect(errors.some(e => e.type === 'error')).toBe(false);
  });
});

// ── T20: declared `secret_refs` scope (mirrors the agent kind) ───────────

const SECRET_LABEL = 'HTTP Secret Test';

/** Seed the flow-secrets setting through the real sealed path (the agent
 *  secret_refs test pattern) — values never touch the test as plaintext rows. */
const seedSecrets = async (plain: Record<string, string>): Promise<void> => {
  const { SETTINGS_KEYS } = await import('@/constants/settings');
  await db.setSetting(SETTINGS_KEYS.SECRETS, db.integrationSecrets.sealSecretsMap(plain));
};

/** One isolated flow + running http node row (node_key = instance key). */
async function seedHttpSecretNode(index: number): Promise<{ flowId: string; nodeId: string; ctx: FlowCtx }> {
  const taskId = `task_http_secret_${index}`;
  const flowId = `flw_http_secret_${index}`;
  const nodeId = `node_http_secret_${index}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    taskId,
    'generic',
    `HTTPSEC-${index}`,
    'http secret scope',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    taskId,
    'http secret scope',
    'active',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    nodeId,
    flowId,
    `http_secret_${index}`,
    'http',
    'running',
    now(),
    now()
  );
  const ctx = {
    flow: {
      id: flowId,
      taskId,
      name: 'http secret scope',
      status: 'active',
      executionMode: 'cloud',
      createdAt: now(),
      updatedAt: now(),
    },
    task: {
      id: taskId,
      type: 'generic',
      key: `HTTPSEC-${index}`,
      summary: 'http secret scope',
      fields: {},
      status: 'open',
      issueType: 'task',
      priority: 'P2',
    },
  } as unknown as FlowCtx;
  return { flowId, nodeId, ctx };
}

function httpSecretNode(index: number): InstanceType<typeof HttpTemplateNode> {
  return new HttpTemplateNode(
    { id: `nt_http_secret_${index}`, name: SECRET_LABEL, description: null, config: {} },
    `http_secret_${index}`
  );
}

describe('HttpTemplateNode — secret_refs (T20)', () => {
  it('a {{secrets.NAME}} ref the node never declared fails loudly before any request', async () => {
    await seedSecrets({ API_KEY: 'sk-http-secret-123' });
    const seeded = await seedHttpSecretNode(1);
    const node = httpSecretNode(1);

    const outcome = await node.run(
      seeded.ctx,
      {},
      { url: 'https://hooks.example.com/{{secrets.API_KEY}}', method: 'GET' }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.eventData?.error).toContain(
      `${SECRET_LABEL}: secret "API_KEY" is not declared in this node's secret_refs`
    );
    // the value never reaches a persisted row, event or the error text
    expect(JSON.stringify(outcome)).not.toContain('sk-http-secret-123');
    const events = await testAll<{ message: string; data: string | null }>(
      `SELECT message, data::text AS data FROM events WHERE node_id=$1`,
      seeded.nodeId
    );
    expect(JSON.stringify(events)).not.toContain('sk-http-secret-123');
  });

  it('a declared-but-unconfigured secret fails loudly at resolution', async () => {
    await seedSecrets({ API_KEY: 'sk-http-secret-123' });
    const seeded = await seedHttpSecretNode(2);
    const node = httpSecretNode(2);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        url: 'https://hooks.example.com/{{secrets.MISSING_KEY}}',
        method: 'GET',
        secret_refs: ['MISSING_KEY'],
      }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.eventData?.error).toContain(
      `${SECRET_LABEL}: secret "MISSING_KEY" is declared in the node's secret_refs but not configured`
    );
  });

  it('a declared secret resolves — rendering passes and the SSRF allowlist is the next gate', async () => {
    await seedSecrets({ API_KEY: 'sk-http-secret-123' });
    const seeded = await seedHttpSecretNode(3);
    const node = httpSecretNode(3);

    // hooks.example.com is on no allowlist (deny-by-default), so a resolved
    // secret is proven by the failure being the SSRF allowlist gate — not a
    // secret error — and the value appearing nowhere in the outcome.
    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        url: 'https://hooks.example.com/{{secrets.API_KEY}}',
        method: 'GET',
        secret_refs: ['API_KEY'],
      }
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.eventData?.error).toContain('not on the http allowlist');
    expect(outcome.eventData?.error).not.toContain('secret');
    expect(JSON.stringify(outcome)).not.toContain('sk-http-secret-123');
  });
});

// ── T21: the output contract compiles from the run config ──────────────────

describe('HttpTemplateNode — run-scoped output contract (T21)', () => {
  it('an instance-added response_map re-contracts the run (catalog def declares none)', async () => {
    const { SETTINGS_KEYS } = await import('@/constants/settings');
    await db.setSetting(SETTINGS_KEYS.HTTP_ALLOWLIST, ['mapped.example.com']);
    const seeded = await seedHttpSecretNode(4);
    const node = httpSecretNode(4);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        url: 'https://mapped.example.com/data',
        method: 'GET',
        response_map: '{"mapped_total": body.total}',
      }
    );

    expect(outcome.status).toBe('done');
    expect(outcome.output).toEqual({ mapped_total: 7 });
  });
});
