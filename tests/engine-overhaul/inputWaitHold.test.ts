/**
 * The durable input hold (agent-converse-input-wait §3.3 — Invariants 7/F2):
 * `NodeDefinition.applyOutcome`'s `waiting` branch parks a running agent at
 * `waiting` with no deadline and lands the pending question durably — the
 * `input_request` artifact, the `agentInputWait` transition, the assistant
 * chat message and the lifecycle event in ONE transaction (§7 row: one
 * transaction; attempt-fenced; no output write; approval gate skipped).
 *
 * Pinned here at the unit level:
 * - the hold batch lands every row (artifact content = the reply-message
 *   JSON, meta = the attempt token; assistant chat row with a null thread;
 *   the lifecycle event; the usage/transcript side-channels) and the node
 *   rests at `waiting` with `attempt_id` and `wait_until` cleared,
 * - the node's `output` column stays untouched,
 * - the approval gate is skipped even when the flow's trigger holds
 *   `wait_for_approval: true`,
 * - attempt-fencing: a stale attempt token throws `RunSupersededError` and
 *   lands nothing.
 *
 * The applyOutcome drives go through the engine-resolved def instance exactly
 * like the run tail does (the completion-batch test's pattern); the loop's
 * end-to-end behavior is the integration suite's subject (next task).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness } from '../helpers/flowHarness';
import { expectTransitionsDeclared } from '../helpers/transitionLogAssert';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { RunSupersededError } = await import('@/lib/engine/errors/runSupersededError');

const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

// ── read handles (SQL reads only — never a write path) ───────────────────────

const nodeRowOf = async (flowId: string, nodeKey: string): Promise<Record<string, unknown>> => {
  const row = await testGet<Record<string, unknown>>(
    `SELECT * FROM nodes WHERE flow_id=$1 AND node_key=$2`,
    flowId,
    nodeKey
  );
  if (!row) throw new Error(`no node row for ${flowId}/${nodeKey}`);
  return row;
};

const artifactsOf = async (
  flowId: string
): Promise<{ kind: string; version: number; status: string; content: string; meta: unknown }[]> =>
  testAll(`SELECT kind, version, status, content, meta FROM artifacts WHERE flow_id=$1 ORDER BY version`, flowId);

const messagesOf = async (
  flowId: string
): Promise<{ role: string; thread: string | null; content: string }[]> =>
  testAll(`SELECT role, thread, content FROM messages WHERE flow_id=$1 ORDER BY created_at, id`, flowId);

const eventsOf = async (flowId: string): Promise<{ type: string; message: string }[]> =>
  testAll(`SELECT type, message FROM events WHERE flow_id=$1 ORDER BY created_at, id`, flowId);

type ApplyOutcomeFn = (ctx: unknown, outcome: unknown, opts?: unknown) => Promise<unknown>;
/** `applyOutcome` is the defs' protected completion door — the test drives it
 *  through the engine-resolved def instance exactly like the run tail does. */
const applyOutcomeOf = async (flowId: string, nodeKey: string): Promise<ApplyOutcomeFn> => {
  const spec = (await harness.graphForFlow(flowId))?.byKey.get(nodeKey);
  if (!spec) throw new Error(`no graph node ${nodeKey} on ${flowId}`);
  const { nodeRegistry } = await import('@/lib/engine/nodes/registry');
  const def = await nodeRegistry.resolve(spec.defKey, nodeKey);
  return (def as unknown as { applyOutcome: ApplyOutcomeFn }).applyOutcome.bind(def);
};

const seedTriageFlow = (approvalOn = false): Promise<string> =>
  harness.seedInlineFlow(
    [
      {
        key: 'triage',
        def: 'nt_st_triage',
        // manual trigger: the fixture parks the triage node for applyOutcome —
        // an auto entry node would have started the walk at creation (J1)
        trigger: { type: 'manual', ...(approvalOn ? { wait_for_approval: true } : {}) },
        config: { mode: 'plan', output: 'json', prompt: 'triage' },
      },
    ],
    []
  );

const QUESTION = 'which severity band should I target?';
const WAITING_OUTCOME = {
  status: 'waiting',
  output: {},
  event: 'triage asks',
  eventData: { question: 'severity band' },
  reply: QUESTION,
};

describe('the durable input hold — applyOutcome\'s waiting branch (agent-converse-input-wait §3.3)', () => {
  test('one hold batch: waiting status, attempt+wait_until cleared, input_request artifact, assistant message, event', async () => {
    const flowId = await seedTriageFlow();
    const attemptId = await flowEngine.claimNode(flowId, 'triage', 'runFromPending');
    // an armed wait would be swept: the hold's transition must clear it
    const nodeId = ((await nodeRowOf(flowId, 'triage')).id as string);
    await testRun(`UPDATE nodes SET wait_until=now() + interval '1 hour' WHERE id=$1`, nodeId);
    const ctx = await flowEngine.ctx(flowId);
    const apply = await applyOutcomeOf(flowId, 'triage');

    const result = await apply(
      ctx,
      {
        ...WAITING_OUTCOME,
        usage: { model: 'test-model', inputTokens: 3, outputTokens: 5 },
        transcript: {
          calls: [{ name: 'read_file', status: 'completed', summary: 'redacted preview' }],
          totalCalls: 1,
          truncated: false,
        },
      },
      { attemptId }
    );

    expect(result).toMatchObject({ status: 'waiting', reply: QUESTION });
    const row = await nodeRowOf(flowId, 'triage');
    expect(row.status).toBe('waiting');
    expect(row.attempt_id ?? null).toBeNull();
    expect(row.wait_until ?? null).toBeNull();

    // the pending question is the durable record: content = the reply-message JSON
    const artifacts = await artifactsOf(flowId);
    const inputRequest = artifacts.find(a => a.kind === 'input_request');
    expect(inputRequest).toBeDefined();
    expect(JSON.parse(inputRequest?.content ?? '')).toEqual({ message: QUESTION });
    expect(inputRequest?.meta).toMatchObject({ attemptId });
    // the side-channels rode the same batch (Invariant F2)
    expect(artifacts.some(a => a.kind === 'usage')).toBe(true);
    expect(artifacts.some(a => a.kind === 'transcript')).toBe(true);

    // the question is in the node's chat: role assistant, no refinement thread
    expect(await messagesOf(flowId)).toEqual([{ role: 'assistant', thread: null, content: QUESTION }]);

    const lifecycle = (await eventsOf(flowId)).filter(e => e.type === 'lifecycle');
    expect(lifecycle.some(e => e.message.includes('triage asks'))).toBe(true);

    expectTransitionsDeclared(flowEngine.transitions, flowId);
  });

  test('the recovery note is appended to the lifecycle event (the terminal path\'s convention)', async () => {
    const flowId = await seedTriageFlow();
    await flowEngine.claimNode(flowId, 'triage', 'runFromPending');
    const ctx = await flowEngine.ctx(flowId);
    const apply = await applyOutcomeOf(flowId, 'triage');

    await apply(ctx, WAITING_OUTCOME, { note: 'recovered after restart' });

    const lifecycle = (await eventsOf(flowId)).filter(e => e.type === 'lifecycle');
    expect(lifecycle.some(e => e.message.includes('triage asks (recovered after restart)'))).toBe(true);
  });

  test('no output write: the node\'s output column stays whatever it was', async () => {
    const flowId = await seedTriageFlow();
    await flowEngine.claimNode(flowId, 'triage', 'runFromPending');
    const nodeId = ((await nodeRowOf(flowId, 'triage')).id as string);
    const SENTINEL = { seeded: 'prior-stage' };
    await testRun(`UPDATE nodes SET output=$2::jsonb WHERE id=$1`, nodeId, JSON.stringify(SENTINEL));
    const ctx = await flowEngine.ctx(flowId);
    const apply = await applyOutcomeOf(flowId, 'triage');

    await apply(ctx, { ...WAITING_OUTCOME, output: { severity: 'high', summary: 'never published' } });

    expect(await harness.nodeOutput(flowId, 'triage')).toEqual(SENTINEL);
  });

  test('the approval gate is skipped: a waiting outcome holds at waiting, never awaiting_approval', async () => {
    const flowId = await seedTriageFlow(true); // wait_for_approval: true on the trigger
    await flowEngine.claimNode(flowId, 'triage', 'runFromPending');
    const ctx = await flowEngine.ctx(flowId);
    const apply = await applyOutcomeOf(flowId, 'triage');

    await apply(ctx, WAITING_OUTCOME);

    expect(await harness.nodeStatus(flowId, 'triage')).toBe('waiting');
  });

  test('attempt-fencing: a stale attempt token throws RunSupersededError and lands nothing', async () => {
    const flowId = await seedTriageFlow();
    await flowEngine.claimNode(flowId, 'triage', 'runFromPending');
    const eventsBefore = await eventsOf(flowId);
    const ctx = await flowEngine.ctx(flowId);
    const apply = await applyOutcomeOf(flowId, 'triage');

    await expect(
      apply(ctx, WAITING_OUTCOME, { fenceSuperseded: true, attemptId: 'att_stale' })
    ).rejects.toThrow(RunSupersededError);

    // the claim survived untouched — the newer attempt still owns the node
    expect(await harness.nodeStatus(flowId, 'triage')).toBe('running');
    expect(await artifactsOf(flowId)).toEqual([]);
    expect(await messagesOf(flowId)).toEqual([]);
    expect(await eventsOf(flowId)).toEqual(eventsBefore);
  });
});
