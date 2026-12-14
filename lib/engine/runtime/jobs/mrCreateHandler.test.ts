/**
 * T06 — the MR persist transaction journals the build's edge-advance
 * intent in the SAME commit as the job completion: a crash after the MR
 * persisted but before the caller's advance dispatch leaves a queued
 * `edge_advance` job the sweep re-drives, instead of a stranded gate.
 * (The sweep-success resume — poller's wrapper calling
 * `advanceAfterMrCreate` — is covered by the chain test.)
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  prisma: null as unknown,
}));

vi.mock('../../nodes/kinds/mergeRequest/mergeRequestExports', () => ({
  mergeRequests: {
    createWithFixes: async (
      _ctx: unknown,
      _branch: unknown,
      opts: { onPersist?: (tx: unknown) => Promise<void> }
    ) => {
      if (opts.onPersist) await opts.onPersist(hoisted.prisma);
      return { iid: 7 };
    },
  },
  isCommitError: () => false,
}));

import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../../db/app');
const { JobQueue } = await import('./jobQueue');
const { MrCreateHandler } = await import('./mrCreateHandler');
const { EdgeAdvanceHandler } = await import('./edgeAdvanceHandler');
const { JOB_KIND } = await import('./constants/jobVocabulary');
const { mrCreateDedupKey, edgeAdvanceDedupKey } = await import('./utils/jobDedupKeys');

beforeAll(async () => {
  hoisted.prisma = db.prisma;
  await resetTestDatabase();
});

describe('MrCreateHandler persist journals the edge advance (T06)', () => {
  it('enqueues the build advance intent inside the persist transaction', async () => {
    const flowId = 'flw_t06_mr';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      `task_${flowId}`,
      'generic',
      'T06-MR',
      'mr journal test',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,now(),now())`,
      flowId,
      `task_${flowId}`,
      't',
      'active'
    );
    const jobs = new JobQueue();
    const { id: jobId } = await jobs.enqueue({
      kind: JOB_KIND.MR_CREATE,
      flowId,
      dedupKey: mrCreateDedupKey(flowId),
      payload: { flowId, emitNodeKey: 'build', gateKey: 'gate', reviewKey: 'review' },
    });
    const job = await jobs.claimById(jobId);
    if (!job) throw new Error('expected the mr_create job to claim');

    const handler = new MrCreateHandler(
      {
        ctx: async () => ({}) as never,
        emitMrFailed: async () => {},
        setNodeStatus: async () => true,
      },
      jobs,
      async () => {}
    );
    const cr = await handler.handle(job);
    expect(cr).not.toBeNull();

    // the mr job completed AND the advance intent is queued in the same commit
    const intent = await testGet<{ id: string; status: string }>(
      `SELECT id, status FROM jobs WHERE dedup_key=$1`,
      edgeAdvanceDedupKey(flowId, 'build', 'advance')
    );
    expect(intent?.status).toBe('queued');
    if (!intent) throw new Error('expected the journaled advance intent');

    // ...and the sweep re-drive from that intent advances the build edges
    const advanced: string[] = [];
    const advancer = new EdgeAdvanceHandler({
      runPostTerminal: async () => {},
      advanceEdges: async (_flowId, nodeKey) => {
        advanced.push(nodeKey);
      },
      dispatchAfterApproval: async () => {},
    });
    await jobs.sweepDue({ [JOB_KIND.EDGE_ADVANCE]: async j => advancer.handle(j) });
    expect(advanced).toEqual(['build']);
    expect((await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, intent.id))?.status).toBe(
      'done'
    );
  });
});
