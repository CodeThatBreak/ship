import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../../db/app');
const { z } = await import('zod');
const { NodeDefinition } = await import('../../nodes/shared/nodeDefinition');
const { NodeAttemptRegistry } = await import('../nodeAttemptRegistry');
const { TransitionAuthority } = await import('./nodeTransitions');
const { TransitionEvents } = await import('./transitionEvents');
const { ContractPipeline } = await import('../contractPipeline');
const { OutputContractError } = await import('../../errors/outputContractError');
const { RunSupersededError } = await import('../../errors/runSupersededError');
const { ConflictError } = await import('../../../errors');
const { NODE_STATUS } = await import('../../constants/nodeStatus');
import type { z as ZodNamespace } from 'zod';
import type { RecoveryResult } from '../../nodes/shared/types/recovery';

/**
 * The transition authority's write contract (Invariant 1): claims stamp
 * attempts, keyed applies respect from-sets, outcomes are attempt-fenced in
 * one statement with the output, and the in-memory log records every applied
 * transition for the test helper's declared-table assert.
 */

const seedFlow = async (flowId: string): Promise<void> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`,
    'generic',
    flowId.toUpperCase(),
    'authority test',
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
};

const seedNode = async (flowId: string, nodeKey: string, status: string): Promise<string> => {
  const nodeId = db.uid('node_');
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,'agent',$4,now(),now())`,
    nodeId,
    flowId,
    nodeKey,
    status
  );
  return nodeId;
};

describe('TransitionAuthority', () => {
  let authority: InstanceType<typeof TransitionAuthority>;

  beforeAll(async () => {
    await resetTestDatabase();
    authority = new TransitionAuthority(new NodeAttemptRegistry(), new TransitionEvents());
  });

  it('claim stamps running + a fresh attempt and marks the registry', async () => {
    const flowId = 'flw_ta_claim';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'build', NODE_STATUS.PENDING);
    const { attemptId } = await authority.claim(flowId, 'build', 'runFromPending');
    expect(attemptId).toMatch(/^att_/);
    expect(
      await testGet<{ status: string; attemptId: string | null; startedAt: Date | null }>(
        `SELECT status, attempt_id AS "attemptId", started_at AS "startedAt" FROM nodes WHERE id=$1`,
        nodeId
      )
    ).toMatchObject({ status: NODE_STATUS.RUNNING, attemptId: attemptId, startedAt: expect.any(Date) });
    expect(authority.records(flowId).some(r => r.key === 'runFromPending' && r.attemptId === attemptId)).toBe(true);
  });

  it('claim rejects a node outside the declared from-set', async () => {
    const flowId = 'flw_ta_conflict';
    await seedFlow(flowId);
    await seedNode(flowId, 'build', NODE_STATUS.DONE);
    await expect(authority.claim(flowId, 'build', 'runFromPending')).rejects.toThrow(ConflictError);
  });

  it('apply respects the from-set, clears the attempt and returns false on a miss', async () => {
    const flowId = 'flw_ta_apply';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'gate', NODE_STATUS.WAITING);
    expect(await authority.apply(flowId, 'gate', 'cancel')).toBe(true);
    expect(
      await testGet<{ status: string; attemptId: string | null }>(
        `SELECT status, attempt_id AS "attemptId" FROM nodes WHERE id=$1`,
        nodeId
      )
    ).toMatchObject({ status: NODE_STATUS.FAILED, attemptId: null });
    // already failed — the from-set misses, fire-and-forget callers see false
    expect(await authority.apply(flowId, 'gate', 'cancel')).toBe(false);
    await expect(authority.applyOrThrow(flowId, 'gate', 'cancel')).rejects.toThrow(ConflictError);
  });

  it('apply refuses claim-shaped keys (only claim writes running)', async () => {
    const flowId = 'flw_ta_claimkey';
    await seedFlow(flowId);
    await seedNode(flowId, 'build', NODE_STATUS.PENDING);
    await expect(authority.apply(flowId, 'build', 'runFromPending')).rejects.toThrow(/Claim it instead/);
  });

  it('publishOutcome writes status + output in one attempt-fenced statement', async () => {
    const flowId = 'flw_ta_outcome';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent', NODE_STATUS.PENDING);
    const { attemptId } = await authority.claim(flowId, 'agent', 'runFromPending');
    await authority.publishOutcome({
      flowId,
      nodeKey: 'agent',
      nodeId,
      attemptId,
      outcome: { status: NODE_STATUS.DONE, output: { answer: 42 }, agentId: 'agent_x' },
    });
    const row = await testGet<{
      status: string;
      attemptId: string | null;
      output: unknown;
      agentId: string | null;
      finishedAt: Date | null;
    }>(
      `SELECT status, attempt_id AS "attemptId", output, agent_id AS "agentId", finished_at AS "finishedAt" FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(row).toMatchObject({
      status: NODE_STATUS.DONE,
      attemptId: null,
      agentId: 'agent_x',
      finishedAt: expect.any(Date),
    });
    expect((row?.output as { answer?: number }).answer).toBe(42);
  });

  it('publishOutcome throws RunSupersededError when the attempt no longer matches', async () => {
    const flowId = 'flw_ta_superseded';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent', NODE_STATUS.PENDING);
    const { attemptId } = await authority.claim(flowId, 'agent', 'runFromPending');
    // a retry superseded the first attempt
    await authority.apply(flowId, 'agent', 'chatRevert', { toStatus: NODE_STATUS.FAILED });
    await authority.claim(flowId, 'agent', 'retry');
    await expect(
      authority.publishOutcome({
        flowId,
        nodeKey: 'agent',
        nodeId,
        attemptId,
        outcome: { status: NODE_STATUS.DONE, output: {} },
      })
    ).rejects.toThrow(RunSupersededError);
  });

  it('publishOutcome rejects an undeclared target status', async () => {
    const flowId = 'flw_ta_undeclared';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent', NODE_STATUS.PENDING);
    await authority.claim(flowId, 'agent', 'runFromPending');
    await expect(
      authority.publishOutcome({
        flowId,
        nodeKey: 'agent',
        nodeId,
        outcome: { status: NODE_STATUS.APPROVED, output: {} },
      })
    ).rejects.toThrow(/cannot target/);
  });

  it('transitionFenced reverts a claimed node to its pre-claim status', async () => {
    const flowId = 'flw_ta_revert';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'plan', NODE_STATUS.AWAITING_APPROVAL);
    const { attemptId } = await authority.claim(flowId, 'plan', 'chatRefine');
    await authority.transitionFenced({
      flowId,
      nodeKey: 'plan',
      nodeId,
      attemptId,
      key: 'chatRevert',
      toStatus: NODE_STATUS.AWAITING_APPROVAL,
      patch: { agent_id: 'agent_y' },
    });
    expect(
      await testGet<{ status: string; agentId: string | null }>(
        `SELECT status, agent_id AS "agentId" FROM nodes WHERE id=$1`,
        nodeId
      )
    ).toMatchObject({ status: NODE_STATUS.AWAITING_APPROVAL, agentId: 'agent_y' });
  });

  it('failFromRunning silently skips a node that already moved on', async () => {
    const flowId = 'flw_ta_fail';
    await seedFlow(flowId);
    await seedNode(flowId, 'gate', NODE_STATUS.PENDING);
    await authority.claim(flowId, 'gate', 'runFromPending');
    await authority.failFromRunning(flowId, 'gate');
    expect(
      await testGet<{ status: string }>(`SELECT status FROM nodes WHERE flow_id=$1 AND node_key='gate'`, flowId)
    ).toMatchObject({ status: NODE_STATUS.FAILED });
    // second call: no longer running — silent no-op, no throw
    await authority.failFromRunning(flowId, 'gate');
  });

  it('apply with a stale attempt token throws RunSupersededError and never moves the successor', async () => {
    const flowId = 'flw_ta_apply_fence';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'gate', NODE_STATUS.PENDING);
    const first = await authority.claim(flowId, 'gate', 'runFromPending');
    // cancel + retry: the successor attempt owns the node now
    await authority.apply(flowId, 'gate', 'cancel');
    const second = await authority.claim(flowId, 'gate', 'retry');
    await expect(
      authority.apply(flowId, 'gate', 'stageError', { attemptId: first.attemptId })
    ).rejects.toThrow(RunSupersededError);
    // successor untouched: still running on ITS token
    expect(
      await testGet<{ status: string; attemptId: string | null }>(
        `SELECT status, attempt_id AS "attemptId" FROM nodes WHERE id=$1`,
        nodeId
      )
    ).toMatchObject({ status: NODE_STATUS.RUNNING, attemptId: second.attemptId });
    // the current token applies cleanly
    expect(await authority.apply(flowId, 'gate', 'stageError', { attemptId: second.attemptId })).toBe(true);
    expect(
      await testGet<{ status: string; attemptId: string | null }>(
        `SELECT status, attempt_id AS "attemptId" FROM nodes WHERE id=$1`,
        nodeId
      )
    ).toMatchObject({ status: NODE_STATUS.FAILED, attemptId: null });
  });

  it('applyOrThrow forwards the attempt fence (superseded, not conflict)', async () => {
    const flowId = 'flw_ta_applyorthrow_fence';
    await seedFlow(flowId);
    await seedNode(flowId, 'gate', NODE_STATUS.PENDING);
    const first = await authority.claim(flowId, 'gate', 'runFromPending');
    await authority.apply(flowId, 'gate', 'cancel');
    await authority.claim(flowId, 'gate', 'retry');
    await expect(
      authority.applyOrThrow(flowId, 'gate', 'stageError', { attemptId: first.attemptId })
    ).rejects.toThrow(RunSupersededError);
    expect(
      await testGet<{ status: string }>(`SELECT status FROM nodes WHERE flow_id=$1 AND node_key='gate'`, flowId)
    ).toMatchObject({ status: NODE_STATUS.RUNNING });
  });

  it('failFromRunning with a stale attempt throws RunSupersededError; the successor keeps status, output and token', async () => {
    const flowId = 'flw_ta_fail_fence';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent', NODE_STATUS.PENDING);
    const first = await authority.claim(flowId, 'agent', 'runFromPending');
    // cancel + retry supersede the first attempt (the BgRunner race)
    await authority.apply(flowId, 'agent', 'chatRevert', { toStatus: NODE_STATUS.FAILED });
    const second = await authority.claim(flowId, 'agent', 'retry');
    // the cancelled run's late rejection tries to fail the node…
    await expect(authority.failFromRunning(flowId, 'agent', first.attemptId)).rejects.toThrow(RunSupersededError);
    // …and the successor is exactly as it was: running, its token, no output
    const row = await testGet<{ status: string; attemptId: string | null; output: unknown }>(
      `SELECT status, attempt_id AS "attemptId", output FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(row?.status).toBe(NODE_STATUS.RUNNING);
    expect(row?.attemptId).toBe(second.attemptId);
    expect(row?.output ?? null).toBeNull();
    // a fenced fail on the CURRENT attempt still lands
    await authority.failFromRunning(flowId, 'agent', second.attemptId);
    expect(
      await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, nodeId)
    ).toMatchObject({ status: NODE_STATUS.FAILED });
    // replaying it: the token is cleared, so the fence reads as superseded
    // (BgRunner swallows this quietly) — never a generic failure
    await expect(authority.failFromRunning(flowId, 'agent', second.attemptId)).rejects.toThrow(
      RunSupersededError
    );
  });

  it('publishOutcome from a superseded pipeline-style finish leaves the successor untouched', async () => {
    const flowId = 'flw_ta_pipeline_supersede';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'pipeline', NODE_STATUS.PENDING);
    const first = await authority.claim(flowId, 'pipeline', 'runFromPending');
    await authority.apply(flowId, 'pipeline', 'cancel');
    const second = await authority.claim(flowId, 'pipeline', 'retry');
    // the old gate loop finishes late (its status check saw the successor running)
    await expect(
      authority.publishOutcome({
        flowId,
        nodeKey: 'pipeline',
        nodeId,
        attemptId: first.attemptId,
        outcome: { status: NODE_STATUS.DONE, output: { pipelineId: 77 } },
      })
    ).rejects.toThrow(RunSupersededError);
    const row = await testGet<{ status: string; attemptId: string | null; output: unknown }>(
      `SELECT status, attempt_id AS "attemptId", output FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(row?.status).toBe(NODE_STATUS.RUNNING);
    expect(row?.attemptId).toBe(second.attemptId);
    expect(row?.output ?? null).toBeNull();
  });

  it('agentInputWait holds a running agent at waiting and clears attempt + wait_until', async () => {
    const flowId = 'flw_ta_inputwait';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent', NODE_STATUS.RUNNING);
    await testRun(
      `UPDATE nodes SET attempt_id='att_hold', wait_until=now() + interval '1 hour' WHERE id=$1`,
      nodeId
    );
    expect(await authority.apply(flowId, 'agent', 'agentInputWait')).toBe(true);
    expect(
      await testGet<{ status: string; attemptId: string | null; waitUntil: Date | null }>(
        `SELECT status, attempt_id AS "attemptId", wait_until AS "waitUntil" FROM nodes WHERE id=$1`,
        nodeId
      )
    ).toMatchObject({ status: NODE_STATUS.WAITING, attemptId: null, waitUntil: null });
    expect(authority.records(flowId).some(r => r.key === 'agentInputWait' && r.to === NODE_STATUS.WAITING)).toBe(true);
  });

  it('agentInputWait is from-set fenced: it never moves a non-running node', async () => {
    const flowId = 'flw_ta_inputwait_fence';
    await seedFlow(flowId);
    await seedNode(flowId, 'agent', NODE_STATUS.WAITING);
    // already waiting — the from-set misses, apply reports it without throwing
    expect(await authority.apply(flowId, 'agent', 'agentInputWait')).toBe(false);
    expect(
      await testGet<{ status: string }>(`SELECT status FROM nodes WHERE flow_id=$1 AND node_key='agent'`, flowId)
    ).toMatchObject({ status: NODE_STATUS.WAITING });
  });

  it('step timing: a pause stamps no finished_at; resume re-stamps started_at; the terminal stamps it', async () => {
    const flowId = 'flw_ta_timing';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent', NODE_STATUS.PENDING);
    await authority.claim(flowId, 'agent', 'runFromPending');
    const afterClaim = await testGet<{ startedAt: Date | null; finishedAt: Date | null }>(
      `SELECT started_at AS "startedAt", finished_at AS "finishedAt" FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(afterClaim?.startedAt).toBeTruthy();
    expect(afterClaim?.finishedAt).toBeNull();
    // pause: waiting is NOT terminal — the leg stays open, no finished_at stamp
    await authority.apply(flowId, 'agent', 'agentInputWait');
    const paused = await testGet<{ startedAt: Date | null; finishedAt: Date | null }>(
      `SELECT started_at AS "startedAt", finished_at AS "finishedAt" FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(paused?.finishedAt).toBeNull();
    // resume: the claim re-stamps started_at — the pair measures the LAST leg
    await authority.claim(flowId, 'agent', 'resumeWait');
    const resumed = await testGet<{ startedAt: Date | null }>(
      `SELECT started_at AS "startedAt" FROM nodes WHERE id=$1`,
      nodeId
    );
    const resumedStartedAt = resumed?.startedAt;
    const claimStartedAt = afterClaim?.startedAt;
    if (!resumedStartedAt || !claimStartedAt) {
      throw new Error('expected started_at stamps after claim and resume');
    }
    expect(resumedStartedAt.getTime()).toBeGreaterThanOrEqual(claimStartedAt.getTime());
    // terminal: failed stamps finished_at on the DB clock, in the same CAS
    await authority.failFromRunning(flowId, 'agent');
    const failed = await testGet<{ finishedAt: Date | null }>(
      `SELECT finished_at AS "finishedAt" FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(failed?.finishedAt).toBeTruthy();
  });

  it('apply runs its UPDATE on the passed tx client (uncommitted until the tx commits)', async () => {
    const flowId = 'flw_ta_apply_tx';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'gate', NODE_STATUS.WAITING);
    await db.transaction(async tx => {
      expect(await authority.apply(flowId, 'gate', 'cancel', { tx })).toBe(true);
      // the write rode the tx: not visible to the outer connection yet
      expect(
        await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, nodeId)
      ).toMatchObject({ status: NODE_STATUS.WAITING });
    });
    // committed with the tx
    expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, nodeId)).toMatchObject({
      status: NODE_STATUS.FAILED,
    });
  });

  it("publishOutcome re-checks the run-scoped contract the run compiled, not the def's catalog schema", async () => {
    const flowId = 'flw_ta_runscoped';
    await seedFlow(flowId);
    const nodeId = await seedNode(flowId, 'agent_node', NODE_STATUS.PENDING);
    // the def-resolved contract is the CATALOG shape (output: markdown); the
    // flow instance's nodes.config re-contracted the run to {mainBroken, findings}
    const catalogDef = new StubOutcomeDef('agent_node', z.object({ markdown: z.string() }));
    const runScoped = z.object({ mainBroken: z.boolean(), findings: z.array(z.string()) });
    const scopedAuthority = new TransitionAuthority(
      new NodeAttemptRegistry(),
      new TransitionEvents(),
      new ContractPipeline()
    );
    scopedAuthority.bindOutcomeContracts({ defOf: async () => catalogDef });
    const { attemptId } = await scopedAuthority.claim(flowId, 'agent_node', 'runFromPending');
    const output = { mainBroken: true, findings: ['deploy job'] };

    // the def-level catalog schema rejects the instance-contract shape — the
    // publish must refuse (the pre-write check, so the row stays untouched)
    await expect(
      scopedAuthority.publishOutcome({
        flowId,
        nodeKey: 'agent_node',
        nodeId,
        attemptId,
        outcome: { status: NODE_STATUS.DONE, output },
      })
    ).rejects.toThrow(OutputContractError);
    expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, nodeId)).toMatchObject({
      status: NODE_STATUS.RUNNING,
    });

    // the run-scoped contract — the SAME contract the run's prompt directive
    // and shaping validated against — is what the authority re-checks
    await scopedAuthority.publishOutcome({
      flowId,
      nodeKey: 'agent_node',
      nodeId,
      attemptId,
      outcome: { status: NODE_STATUS.DONE, output },
      outputSchema: runScoped,
    });
    const row = await testGet<{ status: string; output: Record<string, unknown> | null }>(
      `SELECT status, output FROM nodes WHERE id=$1`,
      nodeId
    );
    expect(row).toMatchObject({ status: NODE_STATUS.DONE });
    expect((row?.output as { mainBroken?: boolean }).mainBroken).toBe(true);
  });
});

/** A minimal def for the authority's contract seam: only what
 * `validateTerminalOutput` reads (key + outputSchema) — the catalog-derived
 * contract a declarative def carries. */
class StubOutcomeDef extends NodeDefinition<Record<string, unknown>, Record<string, unknown>> {
  readonly key: string;
  readonly label = 'Stub';
  readonly promptKeys = [] as const;
  readonly order = 1;
  readonly inputSchema = z.looseObject({}) as ZodNamespace.ZodType<Record<string, unknown>>;
  readonly outputSchema: ZodNamespace.ZodType<Record<string, unknown>>;

  constructor(key: string, outputSchema: ZodNamespace.ZodType<Record<string, unknown>>) {
    super();
    this.key = key;
    this.outputSchema = outputSchema;
  }

  async run(): Promise<never> {
    throw new Error('stub def never runs');
  }

  async recover(): Promise<RecoveryResult> {
    return { kind: 'manual', reason: 'stub never recovers' };
  }
}
