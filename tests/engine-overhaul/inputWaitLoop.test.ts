/**
 * The input-wait engine loop (agent-converse-input-wait §7 — PR 2's
 * integration suite): the design's ACCEPTANCE test plus the case-matrix rows
 * the unit files cannot see end to end.
 *
 * Pinned here at the engine level, on the real stage/chat/walk paths:
 * - R1/R2 (the acceptance loop): a run whose agent answers with the reply
 *   envelope holds the node at `waiting` (no deadline, `input_request`
 *   artifact, the question in chat, `agent_replied` emitted, downstream
 *   never advanced); the developer's chat answer claims through `chatRefine`,
 *   follows up on the SAME agent session, lands `done` and the edge advances.
 * - R3: the agent asks again — the claimed turn lands no outcome and the node
 *   is conversable again at `waiting`; the loop continues until output lands.
 * - R4: cancel during the hold fails the node; retry re-runs the recorded
 *   input to a terminal.
 * - R6: a non-refinable decision never holds — the reply maps to the
 *   `agent_reported` failure with the question in chat.
 * - R7: a refine turn on a conversable node that replies reverts the claim to
 *   the pre-claim status; the reply is the assistant message (§3.4 — a turn
 *   question never holds anything).
 * - R10: the answer to a first-run question rides as feedback on the same
 *   session — the recorded input keeps the original prompt next to the
 *   feedback (no replacement).
 *
 * Regression pins this design makes load-bearing live with their owners:
 * `chatRefine` claims from `waiting` and `chatRevert` returns to `waiting`
 * are exercised by the loop tests here; the reconciler's null-deadline no-op
 * is pinned in `reconcileStates.test.ts`; `sweepDueWaits` never firing null
 * deadlines is pinned in `lib/engine/runtime/waits/waitStore.test.ts`
 * ("a webhook wait is indefinite — the sweep never fires it"); the restart
 * replay (R5) is pinned in `recoverAbi.test.ts`.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testAll, testGet } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort, type AgentCall } from '../helpers/fakeAgentPort';
import { expectTransitionsDeclared } from '../helpers/transitionLogAssert';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');

const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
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

const artifactsOf = async (flowId: string): Promise<{ kind: string; content: string }[]> =>
  testAll(`SELECT kind, content FROM artifacts WHERE flow_id=$1 ORDER BY version`, flowId);

const inputRequestOf = async (flowId: string): Promise<{ content: string } | undefined> =>
  (await artifactsOf(flowId)).find(a => a.kind === 'input_request');

const messagesOf = async (
  flowId: string
): Promise<{ role: string; thread: string | null; content: string }[]> =>
  testAll(`SELECT role, thread, content FROM messages WHERE flow_id=$1 ORDER BY created_at, id`, flowId);

/** The agent id the node's FIRST agent run started under (the asking run of
 *  the loop) — `runs.agent_ref` after the runner upgraded the claim's
 *  `pending` placeholder. */
const firstAgentRefOf = async (flowId: string, nodeKey: string): Promise<string | null> => {
  const row = await testGet<{ agentRef: string }>(
    `SELECT r.agent_ref AS "agentRef" FROM runs r JOIN nodes n ON n.id = r.node_id
     WHERE n.flow_id=$1 AND n.node_key=$2 AND r.agent_ref IS NOT NULL AND r.agent_ref <> 'pending'
     ORDER BY r.created_at, r.id LIMIT 1`,
    flowId,
    nodeKey
  );
  return row?.agentRef ?? null;
};

type FollowUpCall = Extract<AgentCall, { kind: 'followUp' }>;
const followUpsOf = (calls: readonly AgentCall[]): FollowUpCall[] =>
  calls.flatMap(c => (c.kind === 'followUp' ? [c] : []));

const lastPrompt = (): string => {
  const prompts = agent.prompts();
  const last = prompts[prompts.length - 1];
  if (last == null) throw new Error('no agent prompt was recorded');
  return last;
};

// ── fixtures ─────────────────────────────────────────────────────────────────

// the declarative agent instance's config, stated in full so the run-scoped
// contract is fixture-controlled (the seeded def's schema would also do —
// this keeps the loop test independent of the catalog's bytes)
const TRIAGE_CONFIG = {
  mode: 'plan',
  output: 'json',
  prompt: 'Triage the reported issue and pick the severity band.',
  output_schema: {
    type: 'object',
    required: ['severity', 'summary'],
    properties: {
      severity: { type: 'string', enum: ['low', 'med', 'high'] },
      summary: { type: 'string' },
    },
  },
};

/**
 * The loop fixture: a manual prep upstream keeps the auto triage node out of
 * entry position (J1 — the creation walk would race the scripted runs), a
 * downstream auto agent observes edge advancement after the hold clears.
 */
const seedLoop = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: 'prep', def: 'nt_st_write_doc', trigger: { type: 'manual' }, config: { runtime: 'shell', script: "echo '{}'" } },
      { key: 'triage', def: 'nt_st_triage', trigger: { type: 'auto' }, config: TRIAGE_CONFIG },
      {
        key: 'next',
        def: 'nt_st_summarize',
        trigger: { type: 'auto' },
        config: { mode: 'plan', output: 'markdown', prompt: 'downstream' },
      },
    ],
    [
      { from: 'prep', to: 'triage' },
      { from: 'triage', to: 'next' },
    ]
  );

const QUESTION = 'which severity band should I target?';
const ANSWER = 'target the high band — it is a data-loss bug.';
const TRIAGE_PICK = JSON.stringify({ severity: 'high', summary: 'data loss on save' });

/** A scripted agent run whose result is the reply envelope. */
const replyRun = (message: string): { status: 'finished'; result: string } => ({
  status: 'finished',
  result: JSON.stringify({ reply: { message } }),
});

/**
 * Hold the fixture's triage node: run the stage with the reply envelope as
 * the only queued outcome. The fake port's last-outcome-repeats convention
 * keeps the consumed reply queued, so every FOLLOW-UP outcome must be pushed
 * after a fresh `agent.drainQueue()` — the helper leaves the queue drained.
 */
const holdTriage = async (flowId: string, question: string): Promise<void> => {
  agent.drainQueue();
  agent.pushRun(replyRun(question));
  await harness.runStage(flowId, 'triage');
  await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'waiting', 'the triage to hold at waiting');
  agent.drainQueue();
};

describe('the input-wait engine loop (agent-converse-input-wait §7)', () => {
  test('the loop: a reply holds at waiting; the chat answer claims, finishes done on the same session, and advances the edge', async () => {
    const flowId = await seedLoop();
    await holdTriage(flowId, QUESTION);
    // the answer turn's contract output, then the downstream agent's run —
    // consumed in order once the answer claims the held node
    agent.pushRun({ status: 'finished', result: TRIAGE_PICK });
    agent.pushRun({ status: 'finished', result: 'downstream body' });

    // R1 — the hold: waiting with no deadline and no attempt, the question
    // durably recorded, the event emitted, and the downstream untouched
    const row = await nodeRowOf(flowId, 'triage');
    expect(row.wait_until ?? null).toBeNull();
    expect(row.attempt_id ?? null).toBeNull();
    const held = await inputRequestOf(flowId);
    if (!held) throw new Error('the hold landed no input_request artifact');
    expect(JSON.parse(held.content)).toEqual({ message: QUESTION });
    const replied = await harness.events(flowId, { nodeKey: 'triage', type: 'agent_replied' });
    expect(replied.some(e => e.message.includes(QUESTION))).toBe(true);
    expect(
      (await messagesOf(flowId)).some(m => m.role === 'assistant' && m.thread === null && m.content === QUESTION)
    ).toBe(true);
    expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');

    // R2 — the answer: chatRefine claims from waiting, the follow-up runs on
    // the SAME agent session, the contract output lands done, edges advance
    const askingAgentRef = await firstAgentRefOf(flowId, 'triage');
    if (!askingAgentRef) throw new Error('the asking run recorded no agent ref');

    await flowEngine.chats.sendChat(flowId, 'triage', ANSWER);

    await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'done', 'the answered triage to land done');
    await until(async () => (await harness.nodeStatus(flowId, 'next')) === 'done', 'the downstream edge to advance');
    expect(await harness.nodeOutput(flowId, 'triage')).toMatchObject({ severity: 'high' });

    const followUp = followUpsOf(agent.calls).find(c => c.agentId === askingAgentRef);
    if (!followUp) throw new Error(`no follow-up started on the asking session ${askingAgentRef}`);
    expect(followUp.prompt).toContain(ANSWER);
    // the claim rode the chatRefine transition (from `waiting`, per the table)
    expect(
      flowEngine.transitions
        .records(flowId)
        .some(r => r.nodeKey === 'triage' && r.key === 'chatRefine' && r.to === 'running')
    ).toBe(true);

    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 15_000);

  test('R3: the agent asks again after the answer — the turn lands no outcome and the loop continues at waiting', async () => {
    const flowId = await seedLoop();
    await holdTriage(flowId, 'which repo should I triage?');
    agent.pushRun(replyRun(QUESTION));

    // the second run replies with ANOTHER envelope: the turn lands no outcome
    // and the node is conversable again at `waiting` — the loop continues
    await flowEngine.chats.sendChat(flowId, 'triage', 'the overhaul repo');
    await until(
      async () => (await messagesOf(flowId)).some(m => m.role === 'assistant' && m.content === QUESTION),
      'the second question to land in chat'
    );
    expect(await harness.nodeStatus(flowId, 'triage')).toBe('waiting');
    expect(await harness.nodeOutput(flowId, 'triage')).toBeNull();
    expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');

    // the second ask REVERTED the claim (the design's R3 loop) — it never
    // re-held: the first hold's input_request artifact remains the only one
    expect(
      flowEngine.transitions
        .records(flowId)
        .some(r => r.nodeKey === 'triage' && r.key === 'chatRevert' && r.to === 'waiting')
    ).toBe(true);
    expect((await artifactsOf(flowId)).filter(a => a.kind === 'input_request')).toHaveLength(1);

    // the third run carries contract output: the loop closes and advances
    agent.drainQueue();
    agent.pushRun({ status: 'finished', result: TRIAGE_PICK });
    agent.pushRun({ status: 'finished', result: 'downstream body' });
    await flowEngine.chats.sendChat(flowId, 'triage', ANSWER);
    await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'done', 'the second answer to land done');
    await until(async () => (await harness.nodeStatus(flowId, 'next')) === 'done', 'the downstream to run after the loop closed');
  }, 15_000);

  test('R4: cancel during the hold fails the node; retry re-runs from the recorded input', async () => {
    const flowId = await seedLoop();
    await holdTriage(flowId, QUESTION);
    agent.pushRun({ status: 'finished', result: TRIAGE_PICK });
    agent.pushRun({ status: 'finished', result: 'downstream body' });

    await flowEngine.cancelNode(flowId, 'triage');
    expect(await harness.nodeStatus(flowId, 'triage')).toBe('failed');

    // retry re-runs the recorded input: a fresh run starts on the recorded
    // prompt and the contract output lands done (the edge then advances)
    const startsBefore = agent.prompts().length;
    await flowEngine.retries.retryNode(flowId, 'triage');
    await until(async () => agent.prompts().length > startsBefore, 'the retry to start a new agent run');
    expect(lastPrompt()).toContain('Triage the reported issue');
    await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'done', 'the retried triage to land done');
    await until(async () => (await harness.nodeStatus(flowId, 'next')) === 'done', 'the downstream to run after the retry');
  }, 15_000);

  test('R6: a non-refinable decision never holds — the reply maps to the agent_reported failure with the question in chat', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'prep', def: 'nt_st_write_doc', trigger: { type: 'manual' }, config: { runtime: 'shell', script: "echo '{}'" } },
        {
          key: 'pick',
          def: 'nt_st_ship_decision',
          trigger: { type: 'auto' },
          config: { source: 'agent', question: 'ship it?', choices: [{ label: 'send' }] },
        },
        {
          key: 'next',
          def: 'nt_st_summarize',
          trigger: { type: 'auto' },
          config: { mode: 'plan', output: 'markdown', prompt: 'downstream' },
        },
      ],
      [
        { from: 'prep', to: 'pick' },
        { from: 'pick', to: 'next', label: 'send' },
      ]
    );
    agent.drainQueue();
    agent.pushRun(replyRun(QUESTION));

    await harness.runStage(flowId, 'pick');

    // no hold: the node failed through the mapped agent_reported path
    expect(await harness.nodeStatus(flowId, 'pick')).toBe('failed');
    expect(await inputRequestOf(flowId)).toBeUndefined();
    expect(
      (await messagesOf(flowId)).some(m => m.role === 'assistant' && m.content === QUESTION)
    ).toBe(true);
    expect(
      (await harness.events(flowId, { nodeKey: 'pick', type: 'agent_replied' })).length
    ).toBeGreaterThan(0);
    // a failure advances nothing
    expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');
  }, 15_000);

  // R7 (§3.4): the turn question never holds — the reply signal escapes
  // execute()'s hold branch (the turn marker rethrows it) and turn()'s branch
  // reverts the claim to the pre-claim status; the message is the reply.
  test('R7: a refine turn whose run replies reverts the claim to the pre-claim status and answers in chat', async () => {
    const flowId = await seedLoop();
    agent.drainQueue();
    agent.pushRun({ status: 'finished', result: TRIAGE_PICK });
    agent.pushRun({ status: 'finished', result: 'downstream body' });
    await harness.runStage(flowId, 'triage');
    await until(async () => (await harness.nodeStatus(flowId, 'next')) === 'done', 'the chain to finish');
    expect(await harness.nodeStatus(flowId, 'triage')).toBe('done');

    // a QUESTION about the agent's work (D10): the reply answers it instead of
    // re-producing output — the claim reverts to `done`, never holds
    const REPLY = 'I skipped them because the diff touched no test files.';
    agent.drainQueue();
    agent.pushRun(replyRun(REPLY));

    await flowEngine.chats.sendChat(flowId, 'triage', 'why did you skip the tests?');

    await until(
      async () => (await messagesOf(flowId)).some(m => m.role === 'assistant' && m.content === REPLY),
      'the turn reply to land in chat'
    );
    expect(await harness.nodeStatus(flowId, 'triage')).toBe('done');
    expect(
      flowEngine.transitions
        .records(flowId)
        .some(r => r.nodeKey === 'triage' && r.key === 'chatRevert' && r.to === 'done')
    ).toBe(true);
    // the claim reverted — it never re-held: no agentInputWait for this turn
    expect(
      flowEngine.transitions
        .records(flowId)
        .some(r => r.nodeKey === 'triage' && r.key === 'agentInputWait')
    ).toBe(false);
    // a turn question never holds: no input_request artifact exists
    expect(await inputRequestOf(flowId)).toBeUndefined();
  }, 15_000);

  test('R10: the answer to a first-run question rides as feedback on the same session, next to the original prompt', async () => {
    const flowId = await seedLoop();
    await holdTriage(flowId, QUESTION);
    agent.pushRun({ status: 'finished', result: TRIAGE_PICK });
    const askingAgentRef = await firstAgentRefOf(flowId, 'triage');
    if (!askingAgentRef) throw new Error('the asking run recorded no agent ref');

    await flowEngine.chats.sendChat(flowId, 'triage', ANSWER);
    await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'done', 'the answered run to land done');

    // the resume is the SAME agent session: the follow-up names the asking
    // run's agent id, and the answer rode its prompt as feedback
    const followUp = followUpsOf(agent.calls).find(c => c.agentId === askingAgentRef);
    if (!followUp) throw new Error(`no follow-up started on the asking session ${askingAgentRef}`);
    expect(followUp.prompt).toContain(ANSWER);
    // the recorded input keeps the original prompt NEXT TO the feedback —
    // the answer never replaced the prompt body (the first-turn path would)
    const recorded = (await nodeRowOf(flowId, 'triage')).input;
    if (recorded == null || typeof recorded !== 'object' || Array.isArray(recorded)) {
      throw new Error('the answered run recorded no input blob');
    }
    const blob = recorded as Record<string, unknown>;
    expect(typeof blob.prompt).toBe('string');
    expect(String(blob.prompt)).toContain('Triage the reported issue');
    expect(blob.feedback).toBe(ANSWER);
  }, 15_000);

  // R10 hold pin (chat-initiated): the FIRST turn on a never-run node — whose
  // pre-claim status is `pending` — never reverts: its reply HOLDS at
  // `waiting` like the auto run's does, so the conversation continues on the
  // same session and the answer lands as feedback next to the recorded run
  // input (the branch mapping inside chat() is chatFirstTurn's domain).
  test('R10 chat-first: the first turn on a pending node holds at waiting and the answer finishes on the same session', async () => {
    const flowId = await seedLoop();
    // the composer's first message on the still-pending triage node starts
    // its first run — the agent answers with a QUESTION (the reply envelope)
    agent.drainQueue();
    agent.pushRun(replyRun(QUESTION));
    await flowEngine.chats.sendChat(flowId, 'triage', 'Triage the reported issue and pick the severity band.');

    // the first turn HOLDS (a first turn never reverts): waiting with the
    // question durably recorded, downstream untouched
    await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'waiting', 'the first turn to hold at waiting');
    const held = await inputRequestOf(flowId);
    if (!held) throw new Error('the first turn landed no input_request artifact');
    expect(JSON.parse(held.content)).toEqual({ message: QUESTION });
    expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');

    // the answer claims from `waiting` and finishes the run on the SAME
    // session — the loop closes and the edge advances
    agent.drainQueue();
    agent.pushRun({ status: 'finished', result: TRIAGE_PICK });
    agent.pushRun({ status: 'finished', result: 'downstream body' });
    const askingAgentRef = await firstAgentRefOf(flowId, 'triage');
    if (!askingAgentRef) throw new Error('the asking run recorded no agent ref');

    await flowEngine.chats.sendChat(flowId, 'triage', ANSWER);
    await until(async () => (await harness.nodeStatus(flowId, 'triage')) === 'done', 'the answered first turn to land done');
    await until(async () => (await harness.nodeStatus(flowId, 'next')) === 'done', 'the downstream to run after the answer');

    const followUp = followUpsOf(agent.calls).find(c => c.agentId === askingAgentRef);
    if (!followUp) throw new Error(`no follow-up started on the asking session ${askingAgentRef}`);
    expect(followUp.prompt).toContain(ANSWER);
  }, 15_000);
});
