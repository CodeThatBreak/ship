/**
 * Plan-node domain pieces on the agent-node infrastructure: the ONE response
 * schema (plan-domain rules as refinements — the retry feedback text depends
 * on their messages), the chat turn paths, and the generated output-contract
 * schemas.
 *
 * Runs against an isolated temp SQLite DB: DATABASE_PATH is read lazily by
 * lib/config.ts, so setting it before the first `db` import isolates the
 * singleton (AGENTS.md §1 — never a real database). The imports hoist it —
 * dynamic imports keep the order.
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

// the registry instantiates every builtin on first load — resolve its import
// cycle from here (not from a mid-evaluation node class) so all classes are
// fully initialized before plan-node is imported
await import('../../registry');
const { PLAN_RESPONSE_JSON_SCHEMA, PlanResponse, withStepIds, PlanInput } = await import('./schema');
const { PlanNode } = await import('./planNode');
const { resolvePlanFailedRetryStatus, resolvePlanTurnPreviousStatus } = await import('./planRetryRevert');
const { RunSupersededError } = await import('../../../errors/runSupersededError');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');
const { NODE_STATUS } = await import('../../../constants/nodeStatus');
import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../../../db/app');

beforeAll(resetTestDatabase);
import type { PlanStep } from './schema';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { NodeRow } from '../../../../db/rows';

/** Messages of a schema's violations for one payload. */
const messagesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.success ? [] : (result.error?.issues ?? []).map(i => i.message);

const step = (id: string, title: string): PlanStep => ({
  id,
  title,
  detail: 'd',
  files: ['f.ts'],
});

describe('PlanResponse — the one plan schema (plan rules as refinements)', () => {
  const valid = {
    markdown: '# Plan',
    steps: [step('s1', 'First'), step('s2', 'Second')],
  };

  it('accepts a valid plan', () => {
    expect(PlanResponse.safeParse(valid).success).toBe(true);
  });

  it('does not advertise retired per-step branch scoping', () => {
    expect(JSON.stringify(PLAN_RESPONSE_JSON_SCHEMA)).not.toContain('"branch"');
  });

  it('rejects duplicate step ids — the retry feedback message', () => {
    const msgs = messagesOf(
      PlanResponse.safeParse({
        ...valid,
        steps: [step('s1', 'First'), step('s1', 'Again')],
      })
    );
    expect(msgs).toContain('duplicate step id "s1"');
  });

  it('withStepIds fills missing ids in order (s1, s2, …)', () => {
    const filled = withStepIds([
      { title: 'First', detail: '', files: [] },
      { title: 'Second', detail: '', files: [] },
    ]);
    expect(filled.map(s => s.id)).toEqual(['s1', 's2']);
  });
});

describe('the generated output-contract schema', () => {
  it('renders the plan response as a JSON Schema object', () => {
    expect(PLAN_RESPONSE_JSON_SCHEMA).toBeTypeOf('object');
    expect(JSON.stringify(PLAN_RESPONSE_JSON_SCHEMA)).toContain('"markdown"');
  });
});

describe('PlanNode — chat via the follow-up contract (docs/plan-conversation-refine.md §3a–c)', () => {
  // real rows for `plan_steps` FKs (the checklist sync writes live rows in the
  // shared test DB — see chatNode's saveArtifact); `db` resolves above with the
  // other dynamic imports
  beforeAll(async () => {
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority)
       VALUES ('task_chat','generic','T-1','plan chat contract test','open','task','P2') ON CONFLICT DO NOTHING`
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at)
       VALUES ('flow-1','task_chat','plan chat contract test','active',$1,$2) ON CONFLICT DO NOTHING`,
      db.now(),
      db.now()
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, agent_id, created_at, updated_at)
       VALUES ('node-1','flow-1','plan','plan','awaiting_approval',NULL,$1,$2) ON CONFLICT DO NOTHING`,
      db.now(),
      db.now()
    );
  });

  const ctx = {
    flow: { id: 'flow-1' },
    task: { key: 'T-1' },
  } as unknown as FlowCtx;

  /** File-scope artifact id counter — each chatNode save needs a unique row id. */
  let chatArtifactSeq = 0;

  /* the LATEST plan artifact row the store sees — version 2, meta parsed like
   * artifact rows really are */
  const prevPlanRow = {
    id: 'art_1',
    version: 2,
    content: '# Plan document',
    meta: { steps: [step('s1', 'First')] },
  };

  /** The stub harness: support journals artifact saves + node updates + events;
   *  the runner answers ONE turn per `executeRun` call from the response queue
   *  (and records both `startAgent` inputs and the run labels). */
  const chatNode = (opts: {
    responses: string[]; // one per expected agent turn
    status?: string;
    /** When set, the live row mirrors sendChat's claim: `running` + attempt token. */
    claimed?: string | null;
    agentId?: string | null;
    /** the node-row agentId MIRROR (must be ignored by followUpOn — T13) */
    mirrorAgentId?: string | null;
    /** when set, executeRun rejects with this error (superseded-run tests) */
    executeRunError?: Error;
    /** when true, the fenced revert throws RunSupersededError (T13) */
    revertSuperseded?: boolean;
    /** the latest plan artifact the store sees (defaults to a version-2 plan) */
    prevRow?: { id: string; version: number; content: string; meta: unknown } | null;
  }) => {
    const observ = {
      startAgentInputs: [] as unknown as {
        prompt: string;
        mode: string;
        followUpOn: string | null;
        model: string | null;
      }[],
      labels: [] as string[],
      savedMetas: [] as (Record<string, unknown> | null)[],
      savedContents: [] as string[],
      savedArts: [] as { id: string; version: number }[],
      nodePatches: [] as Record<string, unknown>[],
      events: [] as string[],
      nodeMessages: [] as string[],
    };
    const support = {
      // the live row: when `claimed` is set it reflects the sendChat claim
      // the engine performs before dispatching the turn (running + attempt)
      nodeByKey: async (flowId: string, key: string) =>
        ({
          id: 'node-1',
          flowId,
          nodeKey: key,
          status: opts.claimed != null ? 'running' : (opts.status ?? 'awaiting_approval'),
          attemptId: opts.claimed ?? null,
          agentId: opts.mirrorAgentId ?? null,
          config: '{}',
        }) as unknown as NodeRow,
      lastAgentId: async () => opts.agentId ?? null,
      // the live attempt token/status of the stub row (the T13 fence reads these)
      nodeAttemptId: async () => opts.claimed ?? null,
      nodeStatus: async () => (opts.claimed != null ? 'running' : (opts.status ?? 'awaiting_approval')),
      setNode: async (_id: string, patch: Record<string, unknown>) => {
        observ.nodePatches.push(patch);
      },
      // the live row is honest in this harness: a fenced patch always applies
      // (the step-02 authority delegates journal in the same patch shape)
      applyTransitionFenced: async (p: { toStatus?: string; patch?: Record<string, unknown> }) => {
        if (opts.revertSuperseded) throw new RunSupersededError('node-1', 'running', 'att_chat');
        observ.nodePatches.push({ status: p.toStatus, ...(p.patch ?? {}) });
      },
      addNodeMessage: async (_flowId: string, _nodeKey: string, content: string) => {
        observ.nodeMessages.push(content);
      },
      applyTransition: async (
        _f: string,
        _k: string,
        _key: string,
        o?: { toStatus?: string; patch?: Record<string, unknown> }
      ) => {
        observ.nodePatches.push({ status: o?.toStatus, ...(o?.patch ?? {}) });
        return true;
      },
      publishOutcome: async (p: {
        outcome: { status: string; output: Record<string, unknown>; agentId?: string | null };
      }) => {
        observ.nodePatches.push({
          status: p.outcome.status,
          output: p.outcome.output,
          agent_id: p.outcome.agentId ?? null,
        });
      },
      // REAL artifact persist (the isolated DB has task/flow/node rows seeded
      // below) so `persistPlan`'s checklist sync can write valid `plan_steps`
      // rows — with the meta/observability journal on top.
      async saveArtifact(nodeId: string, flowId: string, kind: string, content: string, meta?: unknown) {
        observ.savedMetas.push((meta ?? null) as Record<string, unknown> | null);
        observ.savedContents.push(content);
        const prev = await testGet<{ v: number | null }>(
          `SELECT MAX(version) AS v FROM artifacts WHERE node_id=$1 AND kind=$2`,
          nodeId,
          kind
        );
        const version = (prev?.v ?? 0) + 1;
        const id = `art_chat_${String(++chatArtifactSeq)}`;
        await testRun(
          `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'draft',$8)`,
          id,
          nodeId,
          flowId,
          kind,
          version,
          content,
          meta ? JSON.stringify(meta) : null,
          db.now()
        );
        const art = { id, version };
        observ.savedArts.push(art);
        return art;
      },
      latestArtifact: async () => (opts.prevRow === undefined ? prevPlanRow : opts.prevRow),
      artifactsOfKind: async () =>
        opts.prevRow === undefined
          ? [{ id: 'art_1', version: 2, content: '# Plan document', meta: prevPlanRow.meta }]
          : [],
      emitLifecycle: async (_flowId: string, _nodeId: string, message: string) => {
        observ.events.push(message);
      },
      // typed pipeline events (step 05: output_retry / output_exhausted / agent_reported)
      emit: async (_flowId: string, _nodeId: string, _kind: string, message: string) => {
        observ.events.push(message);
      },
      // the completion batch (step 06) runs its writes through the support
      // transaction — the stub executes the batch inline against the real DB
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
      // the central approval gate (applyOutcome consults it; the stub never holds)
      requiresApproval: () => Promise.resolve(false),
    } as unknown as NodeSupport;
    const runner = {
      startAgent: (_ctx: FlowCtx, input: unknown) => {
        observ.startAgentInputs.push(input as never);
        return Promise.resolve({ agentId: 'agent_1', runId: 'run_1' });
      },
      executeRun: (_ctx: FlowCtx, _nodeId: string, start: () => Promise<unknown>, label: string) => {
        observ.labels.push(label);
        if (opts.executeRunError) return Promise.reject(opts.executeRunError);
        return start().then(() => ({
          result: {
            status: 'finished',
            result: responses.shift(),
            sessionId: 'session_1',
            durationMs: 1,
            usage: null,
          },
        }));
      },
    } as unknown as AgentRunner;
    const responses = [...opts.responses];
    const node = new PlanNode(
      support as unknown as NodeSupport,
      runner as unknown as AgentRunner,
      {
        taskContext: () => 'TASK-1 context',
        taskLabel: () => 'task',
        taskPromptVars: () => ({ 'task.context': 'TASK-1 context', 'task.type': 'task' }),
        execMode: () => 'cloud',
      } as unknown as FlowContextHelper
    );
    return { node, observ };
  };

  const validPlanPayload = {
    markdown: '# Plan (refined)',
    steps: [step('s1', 'First'), step('s2', 'Second')],
  };

  it('previewPrompt provides every task var to the body', async () => {
    const vars = {
      'task.context': 'T-PV context',
      'task.key': 'T-PV',
      'task.summary': 'plan preview test',
      'task.type': 'story',
      'task.description': 'plan preview task description',
      'task.status': 'open',
      'task.priority': 'P2',
      'task.issue_type': 'story',
      'task.canonical_status': 'todo',
      'task.canonical_priority': 'medium',
      'task.canonical_issue_type': 'story',
      'task.repo_url': 'https://git.example.com/repo.git',
    };
    const ctxHelper = {
      taskContext: () => vars['task.context'],
      taskLabel: () => vars['task.type'],
      taskPromptVars: () => vars,
      execMode: () => 'cloud',
    } as unknown as FlowContextHelper;
    const node = new PlanNode({} as NodeSupport, {} as AgentRunner, ctxHelper);
    const body = TASK_PROMPT_VAR_NAMES.map(name => `${name}={{${name}}};`).join('\n');
    const row = {
      id: 'node_prev',
      flowId: 'flow-1',
      nodeKey: 'plan',
      type: 'plan',
      status: 'pending',
      config: { prompt_body: body },
    } as unknown as NodeRow;

    const preview = await node.previewPrompt(ctx, row, {});
    if (!preview) throw new Error('expected a plan preview');

    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(preview.assembly.final, name).not.toContain(`{{${name}}}`);
      expect(preview.assembly.final, name).not.toContain(`${name}=;`);
    }
  });

  it('reply-only turn: the reply comes back; NO artifact, no status change, no checklist event, no version', async () => {
    const { node, observ } = chatNode({ responses: [JSON.stringify({ reply: 'Answered: step 2 is blocked.' })] });
    const reply = await node.chat(ctx, 'why is step 2 blocked?');
    expect(reply).toBe('Answered: step 2 is blocked.');
    expect(observ.savedMetas).toHaveLength(0);
    // the reply-only revert restores the pre-claim (chat-ready) status
    expect(observ.nodePatches.some(p => p.status === 'awaiting_approval')).toBe(true);
    expect(observ.events).toHaveLength(0);
    expect(observ.startAgentInputs).toHaveLength(1);
    // the same-session follow-up turn, labelled as the conversation kind it is
    const turn = observ.startAgentInputs[0];
    expect(turn.mode).toBe('plan');
    expect(turn.followUpOn).toBeNull();
    expect(observ.labels).toEqual(['plan chat']);
  });

  it('plan-bearing turn: the reply flows AND the version lands through the refine path', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Moved step 2 below step 1.', plan: validPlanPayload })],
    });
    const reply = await node.chat(ctx, 'move step 2 below step 1');
    expect(reply).toBe('Moved step 2 below step 1.');
    // one new plan artifact version, with the conversation meta
    expect(observ.savedContents).toEqual(['# Plan (refined)']);
    const meta = observ.savedMetas[0] as Record<string, unknown>;
    expect(meta.feedback).toBe('move step 2 below step 1');
    expect(meta.refinedFrom).toEqual({ version: 2, source: 'chat' });
    // the node row landed exactly like a normal refine's outcome
    const art = observ.savedArts[0];
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
    expect(observ.nodePatches.find(p => p.output != null)?.output).toMatchObject({ latestArtifact: art.id });
    expect(observ.events).toContain(`plan v${art.version} ready for review · 2 steps`);
    // the checklist synced from the plan payload (Id runs through the store's
    // real syncFromPlan into the live rows)
    const checklist = await testAll<{ title: string }>(
      `SELECT title FROM plan_steps WHERE flow_id=$1 ORDER BY position`,
      'flow-1'
    );
    expect(checklist.map(r => r.title)).toEqual(['First', 'Second']);
  });

  it('an invalid plan: exactly ONE feedback retry turn, then a plain refusal — the node never becomes failed', async () => {
    const invalid = { ...validPlanPayload, steps: [step('s1', 'First'), step('s1', 'Again')] };
    const { node, observ } = chatNode({
      responses: [
        JSON.stringify({ reply: 'Fixed.', plan: invalid }),
        JSON.stringify({ reply: 'Fixed for real.', plan: invalid }),
      ],
    });
    const reply = await node.chat(ctx, 'dedupe the steps');
    expect(observ.startAgentInputs).toHaveLength(2); // the initial turn + ONE retry
    expect(observ.labels).toEqual(['plan chat', 'plan chat retry']);
    expect(observ.savedMetas).toHaveLength(0); // no partial version ever persisted
    // the pipeline's typed `output_retry` event (step 05) names the retry
    expect(observ.events).toContain('plan chat: output contract failed. Retrying with feedback (schema_mismatch)');
    expect(observ.events).toContain('plan refine failed validation. Nothing was changed');
    expect(reply).toContain("I couldn't produce a valid plan for that.");
    expect(reply).toContain('duplicate step id');
    expect(reply).toContain('nothing was changed');
  });

  it('the retry machine heals a valid second turn: the version lands, the reply carries', async () => {
    const invalid = { ...validPlanPayload, steps: [step('s1', 'First'), step('s1', 'Again')] };
    const { node, observ } = chatNode({
      responses: [
        JSON.stringify({ reply: 'Fixed.', plan: invalid }),
        JSON.stringify({ reply: 'Fixed for real.', plan: validPlanPayload }),
      ],
    });
    const reply = await node.chat(ctx, 'dedupe the steps');
    expect(reply).toBe('Fixed for real.');
    expect(observ.savedMetas).toHaveLength(1);
    expect((observ.savedMetas[0] as Record<string, unknown>).refinedFrom).toEqual({ version: 2, source: 'chat' });
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
  });

  it('apply after sendChat claim: a running node still persists the plan when the turn completes', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Planned.', plan: validPlanPayload })],
      status: 'running',
    });
    const reply = await node.chat(ctx, 'first turn');
    expect(reply).toBe('Planned.');
    expect(observ.savedMetas).toHaveLength(1);
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
  });

  it('the plan_refine feedback turn carries the developer message + the follow-up contract', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Answered.' })],
    });
    await node.chat(ctx, 'why is step 2 blocked?');
    const turn = observ.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('why is step 2 blocked?');
    expect(turn.prompt).toContain('The conversation continues');
    expect(turn.prompt).toContain('"reply"');
  });

  it('guard refusal per §3b: a done node keeps its state; the reply answers AND explains', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'On it.', plan: validPlanPayload })],
      status: 'done',
    });
    const reply = await node.chat(ctx, 'move step 2');
    expect(reply).toContain('On it.');
    expect(reply).toContain("can't update the plan while it is done");
    expect(observ.savedMetas).toHaveLength(0);
    expect(observ.events).toContain('plan update ignored. Node done');
  });

  it("the turn's OWN sendChat claim does not refuse the apply — the guard fences on the attempt (regression)", async () => {
    // the production timeline: sendChat claims (running + attempt) BEFORE the
    // turn dispatches, and the engine hands over the pre-claim status
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Moved step 2 below step 1.', plan: validPlanPayload })],
      claimed: 'att_chat',
    });
    const reply = await node.turn(ctx, 'move step 2 below step 1', {
      model: 'm',
      thread: null,
      previousStatus: 'awaiting_approval',
    });
    expect(reply).toBe('Moved step 2 below step 1.');
    expect(observ.events).not.toContain('plan update ignored. Node running');
    // the refine landed + the node came back off the claimed running state
    expect(observ.savedMetas).toHaveLength(1);
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
    expect(observ.nodePatches.some(p => p.status === 'running')).toBe(false);
  });

  it('a reply-only turn on a claimed node restores the PRE-claim status — no stuck running', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Answered: step 2 is blocked.' })],
      claimed: 'att_chat',
    });
    const reply = await node.turn(ctx, 'why is step 2 blocked?', {
      model: 'm',
      thread: null,
      previousStatus: 'awaiting_approval',
    });
    expect(reply).toBe('Answered: step 2 is blocked.');
    expect(observ.savedMetas).toHaveLength(0);
    // the revert wrote the pre-claim status back (the old bug wrote `running` here)
    expect(observ.nodePatches).toContainEqual(expect.objectContaining({ status: 'awaiting_approval' }));
    expect(observ.nodePatches.some(p => p.status === 'running')).toBe(false);
  });

  it('a reply-envelope turn reverts like agent_reported: pre-claim status restored, the message is the reply', async () => {
    // the bidirectional reply envelope (D10): the agent answered through the
    // envelope instead of the plan JSON shape — the signal escapes the
    // contract application into the turn's catch, which reverts and answers
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: { message: 'which step should I plan first?' } })],
      claimed: 'att_chat',
    });
    const reply = await node.turn(ctx, 'start this', {
      model: 'm',
      thread: null,
      previousStatus: 'awaiting_approval',
    });
    expect(reply).toBe('which step should I plan first?');
    expect(observ.savedMetas).toHaveLength(0);
    // the revert wrote the pre-claim status back — same target as agent_reported
    expect(observ.nodePatches).toContainEqual(expect.objectContaining({ status: 'awaiting_approval' }));
    expect(observ.nodePatches.some(p => p.status === 'running')).toBe(false);
    // the signal escaped the output pipeline untouched (its typed event fired)
    expect(observ.events.some(e => e.includes('the agent replied'))).toBe(true);
  });

  it('guard refusal per §3b: an approved plan refuses mid-build the same way', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Sure.', plan: validPlanPayload })],
      status: 'approved',
    });
    const reply = await node.chat(ctx, 'add a step');
    expect(reply).toContain("can't update the plan while it is approved");
    expect(observ.savedMetas).toHaveLength(0);
    expect(observ.events).toContain('plan update ignored. Node approved');
  });

  it('a first apply on a pending node (not UI-reachable; contract-required) lands version 1 → awaiting_approval', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Planned.', plan: validPlanPayload })],
      status: 'pending',
      prevRow: null, // no plan yet: the FIRST apply
    });
    const reply = await node.chat(ctx, 'start this');
    expect(reply).toBe('Planned.');
    expect(observ.savedMetas).toHaveLength(1);
    // no previous version: the refine provenance records version 0
    expect((observ.savedMetas[0] as Record<string, unknown>).refinedFrom).toEqual({ version: 0, source: 'start' });
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
  });

  it('a failed node accepts the apply as the rescue path (§3b): status → awaiting_approval', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Recovered.', plan: validPlanPayload })],
      status: 'failed',
    });
    const reply = await node.chat(ctx, 'fix and re-plan');
    expect(reply).toBe('Recovered.');
    const art = observ.savedArts[0];
    expect(art).toBeDefined();
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
    expect(observ.events).toContain(`plan v${art.version} ready for review · 2 steps`);
  });

  it('a superseded executeRun answers quietly — no throw, no artifact, no revert of the successor (T13)', async () => {
    const { node, observ } = chatNode({
      responses: [],
      claimed: 'att_chat',
      executeRunError: new RunSupersededError('node-1', 'cancelled', 'att_chat'),
    });
    const reply = await node.turn(ctx, 'move step 2', { model: 'm', thread: null, previousStatus: 'awaiting_approval' });
    expect(reply).toBe('');
    expect(observ.savedMetas).toHaveLength(0);
    expect(observ.nodePatches.some(p => typeof p.status === 'string')).toBe(false);
  });

  it('a superseded revert answers quietly — the successor keeps its claim (T13)', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Answered.' })],
      claimed: 'att_chat',
      revertSuperseded: true,
    });
    const reply = await node.turn(ctx, 'why?', { model: 'm', thread: null, previousStatus: 'awaiting_approval' });
    expect(reply).toBe('');
    expect(observ.savedMetas).toHaveLength(0);
    expect(observ.nodePatches.some(p => p.status === 'awaiting_approval')).toBe(false);
  });

  it('a superseded revert on the reply-signal path also answers quietly (T13)', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: { message: 'which step first?' } })],
      claimed: 'att_chat',
      revertSuperseded: true,
    });
    const reply = await node.turn(ctx, 'start this', { model: 'm', thread: null, previousStatus: 'awaiting_approval' });
    expect(reply).toBe('');
    expect(observ.savedMetas).toHaveLength(0);
  });

  it('auto-start reply-only turn: the reply is persisted to chat and the node holds at waiting (T13)', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Which module owns auth?' })],
      claimed: 'att_auto',
    });
    const outcome = await node.run(
      ctx,
      PlanInput.parse({ autoStart: true, prompt: 'materialized prompt', previousStatus: 'pending' }),
      {}
    );
    expect(outcome.status).toBe('waiting');
    expect(outcome.reply).toBe('Which module owns auth?');
    // the durable hold persisted the assistant reply before any status move
    expect(observ.nodeMessages).toEqual(['Which module owns auth?']);
    expect(observ.savedContents[0]).toBe(JSON.stringify({ message: 'Which module owns auth?' }));
  });

  it('a plan without a reply is accepted with the PLAN_UPDATED_REPLY default (T13)', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ plan: validPlanPayload })],
      claimed: 'att_chat',
    });
    const reply = await node.turn(ctx, 're-plan it', { model: 'm', thread: null, previousStatus: 'awaiting_approval' });
    expect(reply).toBe('Plan updated.');
    expect(observ.savedContents).toEqual(['# Plan (refined)']);
    expect(observ.nodePatches.some(p => p.status === 'done')).toBe(true);
  });

  it('followUpOn resumes the latest run-row agent, never the node-row mirror (T13)', async () => {
    const { node, observ } = chatNode({
      responses: [JSON.stringify({ reply: 'Answered.' })],
      agentId: 'agent_latest',
      mirrorAgentId: 'agent_stale',
    });
    await node.chat(ctx, 'why is step 2 blocked?');
    expect(observ.startAgentInputs[0]?.followUpOn).toBe('agent_latest');
  });
});

describe('resolvePlanFailedRetryStatus — no recorded turn revert targets', () => {
  it('returns pending when there is no plan artifact and no safe previousStatus', () => {
    expect(resolvePlanFailedRetryStatus(PlanInput.parse({}), false)).toBe(NODE_STATUS.PENDING);
  });

  it('returns awaiting_approval when a plan version exists and previousStatus is absent', () => {
    expect(resolvePlanFailedRetryStatus(PlanInput.parse({}), true)).toBe(NODE_STATUS.AWAITING_APPROVAL);
  });

  it('honors a safe previousStatus over the artifact fallback', () => {
    expect(
      resolvePlanFailedRetryStatus(PlanInput.parse({ previousStatus: NODE_STATUS.AWAITING_APPROVAL }), false)
    ).toBe(NODE_STATUS.AWAITING_APPROVAL);
  });

  it('skips running/failed previousStatus and falls back to awaiting_approval when a plan exists', () => {
    expect(resolvePlanFailedRetryStatus(PlanInput.parse({ previousStatus: NODE_STATUS.RUNNING }), true)).toBe(
      NODE_STATUS.AWAITING_APPROVAL
    );
  });
});

describe('resolvePlanTurnPreviousStatus — revert target while claimed running', () => {
  it('uses prior input previousStatus when the live row is running', () => {
    expect(
      resolvePlanTurnPreviousStatus(
        NODE_STATUS.RUNNING,
        PlanInput.parse({ previousStatus: NODE_STATUS.AWAITING_APPROVAL })
      )
    ).toBe(NODE_STATUS.AWAITING_APPROVAL);
  });

  it('uses the live status when the node is not running', () => {
    expect(resolvePlanTurnPreviousStatus(NODE_STATUS.AWAITING_APPROVAL, PlanInput.parse({}))).toBe(
      NODE_STATUS.AWAITING_APPROVAL
    );
  });

  it('a status outside the declared chatRevert to-set falls back to pending (T13)', () => {
    expect(resolvePlanTurnPreviousStatus(NODE_STATUS.RUNNING, PlanInput.parse({ previousStatus: 'skipped' }))).toBe(
      NODE_STATUS.PENDING
    );
    expect(resolvePlanTurnPreviousStatus('skipped', PlanInput.parse({}))).toBe(NODE_STATUS.PENDING);
    expect(
      resolvePlanFailedRetryStatus(PlanInput.parse({ previousStatus: 'approved' }), false)
    ).toBe(NODE_STATUS.PENDING);
  });
});

describe('PlanNode — recover() replays the first-run reply hold (agent-converse-input-wait R5)', () => {
  const ctx = {
    flow: { id: 'flow-1' },
    task: { key: 'T-1' },
  } as unknown as FlowCtx;

  /** A stub support journaling exactly what the hold batch writes; the plan
   *  node's `applyOutcome` (inherited) routes the waiting outcome through it. */
  const recoverStub = () => {
    const journal = {
      artifacts: [] as { kind: string; content: string; meta: unknown }[],
      transitions: [] as string[],
      nodeMessages: [] as { flowId: string; nodeKey: string; content: string }[],
      events: [] as string[],
    };
    const support = {
      nodeByKey: async () =>
        ({
          id: 'node-1',
          flowId: 'flow-1',
          nodeKey: 'plan',
          status: 'running',
          attemptId: null,
          agentId: null,
          config: '{}',
        }) as unknown as NodeRow,
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
      saveArtifact: async (_nodeId: string, _flowId: string, kind: string, content: string, meta?: unknown) => {
        journal.artifacts.push({ kind, content, meta: meta ?? null });
        return { id: 'art_rec', version: 1 };
      },
      applyTransition: async (_flowId: string, _nodeKey: string, key: string) => {
        journal.transitions.push(key);
        return true;
      },
      addNodeMessage: async (flowId: string, nodeKey: string, content: string) => {
        journal.nodeMessages.push({ flowId, nodeKey, content });
      },
      emitLifecycle: async (_flowId: string, _nodeId: string, message: string) => {
        journal.events.push(message);
      },
      requiresApproval: () => Promise.resolve(false),
    } as unknown as NodeSupport;
    return { support, journal };
  };

  const recoverNodeRow = (input: Record<string, unknown>): NodeRow =>
    ({
      id: 'node-1',
      flowId: 'flow-1',
      nodeKey: 'plan',
      status: 'running',
      attemptId: null,
      agentId: null,
      config: '{}',
      input,
    }) as unknown as NodeRow;

  const QUESTION = 'which step should own the auth spike?';

  it('a first-run recorded reply envelope replays the hold — waiting with the question, never manual', async () => {
    const { support, journal } = recoverStub();
    const node = new PlanNode(support, {} as AgentRunner, {
      taskContext: () => 'TASK-1 context',
      taskLabel: () => 'task',
      taskPromptVars: () => ({ 'task.context': 'TASK-1 context', 'task.type': 'task' }),
      execMode: () => 'cloud',
    } as unknown as FlowContextHelper);
    // first-run case: the recorded input carries no plan turn (PlanInput's defaults)
    const nodeRow = recoverNodeRow(PlanInput.parse({}));

    const recovered = await node.recover(
      ctx,
      nodeRow,
      { status: 'finished', result: JSON.stringify({ reply: { message: QUESTION } }) },
      'server restarted'
    );

    expect(recovered).toEqual({ kind: 'recovered' });
    // the hold batch: the input_request artifact + the agentInputWait transition
    expect(journal.artifacts).toEqual([
      { kind: 'input_request', content: JSON.stringify({ message: QUESTION }), meta: null },
    ]);
    expect(journal.transitions).toEqual(['agentInputWait']);
    // the question is in the node's chat as the assistant side
    expect(journal.nodeMessages).toEqual([{ flowId: 'flow-1', nodeKey: 'plan', content: QUESTION }]);
    // the hold's lifecycle event carries the recovery note (this file's `recovered:` convention)
    expect(journal.events).toEqual(['Plan asked the developer (recovered: server restarted)']);
  });

  it('a non-reply recorded result keeps the manual reason — the hold never shadows the fall-through', async () => {
    const { support } = recoverStub();
    const node = new PlanNode(support, {} as AgentRunner, {
      taskContext: () => 'TASK-1 context',
      taskLabel: () => 'task',
      taskPromptVars: () => ({ 'task.context': 'TASK-1 context', 'task.type': 'task' }),
      execMode: () => 'cloud',
    } as unknown as FlowContextHelper);

    const declined = await node.recover(
      ctx,
      recoverNodeRow(PlanInput.parse({})),
      { status: 'finished', result: '{"markdown": "# a plan body"}' },
      'server restarted'
    );

    expect(declined).toEqual({ kind: 'manual', reason: 'the recorded input has no plan turn to replay' });
  });
});
