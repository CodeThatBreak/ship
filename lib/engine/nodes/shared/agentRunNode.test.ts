/**
 * AgentRunNode tier (§T4b): the reply-envelope handling — `turn()`'s revert
 * branch (agent-converse-input-wait §3.4), `execute()`'s refinable hold
 * switch (the durable `waiting` outcome through `applyOutcome`'s hold batch,
 * §3.3/D5) with the non-refinable R6 chat+failure mapping kept, and the
 * shared `replayReplyEnvelope` recover() helper (§3.5).
 *
 * Runs against an isolated temp SQLite DB: DATABASE_PATH is read lazily by
 * lib/config.ts, so setting it before the first `db` import isolates the
 * singleton (AGENTS.md §1 — never a real database). No node run touches the
 * DB here, but the imports hoist it — dynamic imports keep the order.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-agent-run-node-')), 'test.db');

const { AgentRunNode } = await import('./agentRunNode');
const { AgentReplySignal } = await import('./agent/replyEnvelope/replyEnvelopeExports');
const { AGENT_OUTPUT_ERROR, AgentOutputError } = await import('./agent/outputError/outputErrorExports');
const { RunSupersededError } = await import('../../errors/runSupersededError');
const { ARTIFACT_KIND } = await import('../../constants/vocabulary');
const { replayReplyEnvelope } = await import('./utils/replayReplyEnvelope');

import { z } from 'zod';
import type { FlowCtx } from './runContext/types/flowContext';
import type { RunOutcome } from './types/runOutcome';
import type { RecoveryResult } from './types/recovery';
import type { NodeCapabilities } from './capabilities';
import type { NodeRow } from '../../../db/rows';
import type { NodeSupport } from './nodeSupport';
import type { AgentRunner, AgentStartInput } from '../../harness/harnessExports';
import type { AgentRunResult } from '../../ports/agentPort';
import type { ExecuteRunResult } from '../../harness/types/agentRunTypes';

/** The opts `execute()` takes — re-declared here because the method is
 *  protected (the tier exposes it only to kinds; tests go through the
 *  subclass seam below). */
interface ExecuteOpts {
  input: Record<string, unknown>;
  prompt: string;
  agent: Omit<AgentStartInput, 'prompt'>;
  label: string;
  finalize: (result: AgentRunResult) => Promise<RunOutcome>;
}

/** A node row shaped for the tested paths: claimed (`running` + attempt
 *  token) or pre-claim, never persisted anywhere. */
const nodeRow = (overrides: Partial<NodeRow> = {}): NodeRow => ({
  id: 'node-1',
  flowId: 'flow-1',
  nodeKey: 'recipe',
  type: 'recipe',
  status: 'running',
  attemptId: null,
  agentId: null,
  agentRef: null,
  sessionId: null,
  label: null,
  config: {},
  joinMode: null,
  input: {},
  output: {},
  startedAt: null,
  finishedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
});

interface SupportJournal {
  transitions: { key: string; toStatus?: string; fenced: boolean; nodeId?: string; attemptId?: string }[];
  nodeMessages: { flowId: string; nodeKey: string; content: string }[];
  setNodes: { id: string; patch: Record<string, unknown> }[];
  artifacts: { nodeId: string; flowId: string; kind: string; content: string; meta?: unknown }[];
  lifecycle: { flowId: string; nodeId: string | null; event: string }[];
  transactions: number;
}

/** A support stub that journals exactly the seams the tested paths touch —
 *  anything else (e.g. `publishOutcome`, which a hold must never reach)
 *  failing loudly beats a silent pass-through. */
const supportStub = (node: NodeRow): { support: NodeSupport; journal: SupportJournal } => {
  const journal: SupportJournal = {
    transitions: [],
    nodeMessages: [],
    setNodes: [],
    artifacts: [],
    lifecycle: [],
    transactions: 0,
  };
  const support = {
    nodeByKey: async (flowId: string, key: string): Promise<NodeRow> => {
      if (flowId !== node.flowId || key !== node.nodeKey) {
        throw new Error(`unexpected node lookup ${flowId}/${key}`);
      }
      return node;
    },
    transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      journal.transactions += 1;
      return fn({});
    },
    applyTransition: async (
      _flowId: string,
      _nodeKey: string,
      key: string,
      opts: { toStatus?: string } = {}
    ): Promise<boolean> => {
      journal.transitions.push({ key, toStatus: opts.toStatus, fenced: false });
      return true;
    },
    applyTransitionFenced: async (params: {
      flowId: string;
      nodeKey: string;
      nodeId: string;
      attemptId: string;
      key: string;
      toStatus?: string;
    }): Promise<void> => {
      journal.transitions.push({
        key: params.key,
        toStatus: params.toStatus,
        fenced: true,
        nodeId: params.nodeId,
        attemptId: params.attemptId,
      });
    },
    setNode: async (id: string, patch: Record<string, unknown>): Promise<void> => {
      journal.setNodes.push({ id, patch });
    },
    addNodeMessage: async (flowId: string, nodeKey: string, content: string): Promise<void> => {
      journal.nodeMessages.push({ flowId, nodeKey, content });
    },
    saveArtifact: async (
      nodeId: string,
      flowId: string,
      kind: string,
      content: string,
      meta?: unknown
    ): Promise<{ id: string; version: number }> => {
      journal.artifacts.push({ nodeId, flowId, kind, content, meta });
      return { id: 'art-1', version: 1 };
    },
    emitLifecycle: async (flowId: string, nodeId: string | null, event: string): Promise<void> => {
      journal.lifecycle.push({ flowId, nodeId, event });
    },
  };
  return { support: support as unknown as NodeSupport, journal };
};

/** A runner stub: `executeRun` hands back the given result without ever
 *  starting an agent; `start` throwing proves it is never reached. */
const runnerStub = (result: AgentRunResult = { status: 'finished' }): AgentRunner =>
  ({
    executeRun: async (): Promise<ExecuteRunResult> => ({ result }),
    startAgent: async (): Promise<never> => {
      throw new Error('the stubbed run never starts an agent');
    },
  }) as unknown as AgentRunner;

/**
 * A minimal tier member: the schemas/routing contract only. `run()` delegates
 * to the injected behavior (a turn test throws from there); `execute()` is
 * reachable through the `runExecute` seam with test-controlled opts.
 */
class ReplyNode extends AgentRunNode<Record<string, unknown>, Record<string, unknown>> {
  readonly key = 'recipe';
  readonly label = 'Recipe';
  readonly promptKeys = [] as const;
  readonly order = 999;
  readonly inputSchema = z.looseObject({}) as z.ZodType<Record<string, unknown>>;
  readonly outputSchema = z.looseObject({}) as z.ZodType<Record<string, unknown>>;
  override readonly capabilities: NodeCapabilities;

  constructor(
    private readonly behavior: () => Promise<RunOutcome>,
    support: NodeSupport,
    runner: AgentRunner,
    capabilities: NodeCapabilities = {}
  ) {
    super(support, runner);
    this.capabilities = capabilities;
  }

  protected override async nodeConfig(_ctx: FlowCtx): Promise<Record<string, unknown>> {
    void _ctx;
    return {};
  }

  async run(ctx: FlowCtx, input: Record<string, unknown>): Promise<RunOutcome> {
    void ctx;
    void input;
    return this.behavior();
  }

  async recover(): Promise<RecoveryResult> {
    return { kind: 'manual', reason: 'stub never recovers' };
  }

  /** The test seam for the protected `execute()` — kinds call it from run(). */
  runExecute(ctx: FlowCtx, opts: ExecuteOpts): Promise<RunOutcome> {
    return this.execute(ctx, opts);
  }
}

const ctx = { flow: { id: 'flow-1', executionMode: 'cloud' }, task: { key: 'T-1' } } as FlowCtx;

/** A fresh per-test ctx: `turn()` marks the ctx it is given (the production
 *  ctx is per-turn — sendChat builds a fresh one per turn), so tests must
 *  never share one mutable object across cases. */
const freshCtx = (): FlowCtx => ({ ...ctx });

describe('AgentRunNode.turn — the reply-signal branch (agent-converse-input-wait §3.4)', () => {
  it('a turn whose agent replies reverts the claim to the pre-claim status and answers with the message', async () => {
    const node = nodeRow({ status: 'running', attemptId: 'att-1' });
    const { support, journal } = supportStub(node);
    const message = 'which invoice do you mean?';
    const replyNode = new ReplyNode(
      async () => {
        throw new AgentReplySignal({ reply: { message }, response: `{"reply": {"message": "${message}"}}` });
      },
      support,
      runnerStub()
    );

    const reply = await replyNode.turn(freshCtx(), 'why is step 2 blocked?', { previousStatus: 'done' });

    // the agent's question IS the turn's answer — no error surfaced
    expect(reply).toBe(message);
    // the claim was handed back fenced, to the pre-claim status: the node is
    // exactly as conversable as before the turn
    expect(journal.transitions).toEqual([
      { key: 'chatRevert', toStatus: 'done', fenced: true, nodeId: 'node-1', attemptId: 'att-1' },
    ]);
  });

  it('a reply with no pre-claim status rethrows the signal — the original failure stays the one reported', async () => {
    const { support, journal } = supportStub(nodeRow());
    const signal = new AgentReplySignal({ reply: { message: 'which invoice?' }, response: '{"reply":{}}' });
    const replyNode = new ReplyNode(
      async () => {
        throw signal;
      },
      support,
      runnerStub()
    );

    // the retry-replay path calls turn() without a previousStatus: there is
    // no target to hand the claim back to, so the signal must escape as-is
    await expect(replyNode.turn(freshCtx(), 'check the costs')).rejects.toBe(signal);
    expect(journal.transitions).toEqual([]);
  });
});

describe('AgentRunNode.execute — the reply-envelope hold switch (agent-converse-input-wait §3.3, D5)', () => {
  it('a refinable kind whose finalize throws the reply signal holds waiting through the hold batch', async () => {
    const node = nodeRow({ status: 'running', attemptId: 'att-1' });
    const { support, journal } = supportStub(node);
    const message = 'Which invoice should I validate?';
    const rawResponse = `{"reply": {"message": "${message}"}}`;
    const replyNode = new ReplyNode(
      async () => ({ status: 'done', output: {}, event: 'unreachable', reply: '' }),
      support,
      runnerStub({ status: 'finished', result: rawResponse }),
      { refinable: true }
    );

    const outcome = await replyNode.runExecute(freshCtx(), {
      input: { feedback: 'validate the invoice' },
      prompt: 'check the costs',
      agent: { name: 'Recipe run' },
      label: 'Recipe',
      finalize: async () => {
        throw new AgentReplySignal({ reply: { message }, response: rawResponse });
      },
    });

    // the run resolves to the durable hold — not a thrown failure
    expect(outcome.status).toBe('waiting');
    expect(outcome.reply).toBe(message);
    expect(outcome.event).toBe('Recipe asked the developer');
    // ONE hold batch through applyOutcome's waiting branch; the terminal
    // publish never runs (publishOutcome is not stubbed — it fails loudly)
    expect(journal.transactions).toBe(1);
    // the input_request artifact carries the message JSON, meta the attempt token
    expect(journal.artifacts).toEqual([
      {
        nodeId: 'node-1',
        flowId: 'flow-1',
        kind: ARTIFACT_KIND.INPUT_REQUEST,
        content: JSON.stringify({ message }),
        meta: { attemptId: 'att-1' },
      },
    ]);
    // the attempt-fenced agentInputWait transition, with no deadline patch
    expect(journal.transitions).toEqual([
      { key: 'agentInputWait', toStatus: undefined, fenced: true, nodeId: 'node-1', attemptId: 'att-1' },
    ]);
    // the assistant chat message comes from the hold batch (exactly once —
    // execute() must not double-write it)
    expect(journal.nodeMessages).toEqual([{ flowId: 'flow-1', nodeKey: 'recipe', content: message }]);
    expect(journal.lifecycle).toEqual([
      { flowId: 'flow-1', nodeId: 'node-1', event: 'Recipe asked the developer' },
    ]);
  });

  it('a non-refinable kind keeps the chat + agent_reported mapping (case R6)', async () => {
    const node = nodeRow({ status: 'running', attemptId: null });
    const { support, journal } = supportStub(node);
    const message = 'Which invoice should I validate?';
    const rawResponse = `{"reply": {"message": "${message}"}}`;
    // capabilities default to {} — decision and every other non-refinable kind
    const replyNode = new ReplyNode(
      async () => ({ status: 'done', output: {}, event: 'unreachable', reply: '' }),
      support,
      runnerStub({ status: 'finished', result: rawResponse })
    );

    let caught: unknown;
    try {
      await replyNode.runExecute(freshCtx(), {
        input: { feedback: 'validate the invoice' },
        prompt: 'check the costs',
        agent: { name: 'Recipe run' },
        label: 'Recipe',
        finalize: async () => {
          throw new AgentReplySignal({ reply: { message }, response: rawResponse });
        },
      });
    } catch (e: unknown) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(AgentOutputError);
    if (!(caught instanceof AgentOutputError)) throw new Error('unreachable');
    // the standard agent_reported failure — the question becomes the reason
    expect(caught.code).toBe(AGENT_OUTPUT_ERROR.AGENT_REPORTED);
    expect(caught.message).toBe(`Recipe: ${message}`);
    expect(caught.detail.reported?.reason).toBe(message);
    // the raw response is carried as the excerpt, like every self-report
    expect(caught.detail.response_excerpt.length).toBeGreaterThan(0);
    // (a) the question landed in the node's chat before the error re-threw
    expect(journal.nodeMessages).toEqual([{ flowId: 'flow-1', nodeKey: 'recipe', content: message }]);
    // (b) no hold: no batch, no transition, no artifact — the node failed
    expect(journal.transactions).toBe(0);
    expect(journal.transitions).toEqual([]);
    expect(journal.artifacts).toEqual([]);
    // only the recorded-input write ran (the run's own bookkeeping)
    expect(journal.setNodes).toEqual([{ id: 'node-1', patch: { input: expect.any(String) } }]);
  });

  it('a turn-claimed refine whose finalize throws the reply signal rethrows it — no hold, no mapping, no chat write (R7)', async () => {
    // the marker rides the real call chain: turn() sets it on the per-turn
    // ctx, the SAME object flows down turn(ctx) → chat(ctx) → run(ctx) →
    // execute(ctx), so the catch sees it
    const turnCtx = { ...freshCtx(), turnClaim: { previousStatus: 'done' } } as FlowCtx;
    const node = nodeRow({ status: 'running', attemptId: 'att-1' });
    const { support, journal } = supportStub(node);
    const message = 'Which invoice should I validate?';
    const rawResponse = `{"reply": {"message": "${message}"}}`;
    const signal = new AgentReplySignal({ reply: { message }, response: rawResponse });
    const replyNode = new ReplyNode(
      async () => ({ status: 'done', output: {}, event: 'unreachable', reply: '' }),
      support,
      runnerStub({ status: 'finished', result: rawResponse }),
      { refinable: true }
    );

    await expect(
      replyNode.runExecute(turnCtx, {
        input: { feedback: 'validate the invoice' },
        prompt: 'check the costs',
        agent: { name: 'Recipe run' },
        label: 'Recipe',
        finalize: async () => {
          throw signal;
        },
      })
    ).rejects.toBe(signal);

    // the signal escaped untouched: no hold batch, no R6 mapping, no chat
    // write — turn()'s branch owns the revert and the reply from here
    expect(journal.transitions).toEqual([]);
    expect(journal.artifacts).toEqual([]);
    expect(journal.nodeMessages).toEqual([]);
    expect(journal.lifecycle).toEqual([]);
    // only the recorded-input write ran (the run's own bookkeeping)
    expect(journal.setNodes).toEqual([{ id: 'node-1', patch: { input: expect.any(String) } }]);
  });

  it('a turn claim on a held (waiting) node rethrows the signal too — the R3 second ask reverts, not re-holds', async () => {
    const turnCtx = { ...freshCtx(), turnClaim: { previousStatus: 'waiting' } } as FlowCtx;
    const node = nodeRow({ status: 'running', attemptId: 'att-1', output: null });
    const { support, journal } = supportStub(node);
    const rawResponse = '{"reply": {"message": "which severity band?"}}';
    const signal = new AgentReplySignal({ reply: { message: 'which severity band?' }, response: rawResponse });
    const replyNode = new ReplyNode(
      async () => ({ status: 'done', output: {}, event: 'unreachable', reply: '' }),
      support,
      runnerStub({ status: 'finished', result: rawResponse }),
      { refinable: true }
    );

    await expect(
      replyNode.runExecute(turnCtx, {
        input: { feedback: 'the overhaul repo' },
        prompt: 'check the costs',
        agent: { name: 'Recipe run' },
        label: 'Recipe',
        finalize: async () => {
          throw signal;
        },
      })
    ).rejects.toBe(signal);
    expect(journal.transitions).toEqual([]);
    expect(journal.artifacts).toEqual([]);
  });

  it('a turn-claimed FIRST turn (prompt-as-body, pre-claim pending) still holds — the recorded prompt survives next to the answer (R10)', async () => {
    const turnCtx = { ...freshCtx(), turnClaim: { previousStatus: 'pending' } } as FlowCtx;
    // the claim flipped the row to `running` before the run started — the
    // first-turn test must read the PRE-CLAIM status off the marker, with the
    // output (still null on a first turn) off the live row
    const node = nodeRow({ status: 'running', attemptId: 'att-1', output: null });
    const { support, journal } = supportStub(node);
    const message = 'Which repo should I triage?';
    const rawResponse = `{"reply": {"message": "${message}"}}`;
    const replyNode = new ReplyNode(
      async () => ({ status: 'done', output: {}, event: 'unreachable', reply: '' }),
      support,
      runnerStub({ status: 'finished', result: rawResponse }),
      { refinable: true }
    );

    const outcome = await replyNode.runExecute(turnCtx, {
      input: { prompt: 'triage the reported issue' },
      prompt: 'triage the reported issue',
      agent: { name: 'Recipe run' },
      label: 'Recipe',
      finalize: async () => {
        throw new AgentReplySignal({ reply: { message }, response: rawResponse });
      },
    });

    // the hold, not the revert: the answer will claim from `waiting` and ride
    // as feedback next to the recorded prompt
    expect(outcome.status).toBe('waiting');
    expect(outcome.reply).toBe(message);
    expect(journal.transactions).toBe(1);
    expect(journal.artifacts).toEqual([
      {
        nodeId: 'node-1',
        flowId: 'flow-1',
        kind: ARTIFACT_KIND.INPUT_REQUEST,
        content: JSON.stringify({ message }),
        meta: { attemptId: 'att-1' },
      },
    ]);
    expect(journal.transitions).toEqual([
      { key: 'agentInputWait', toStatus: undefined, fenced: true, nodeId: 'node-1', attemptId: 'att-1' },
    ]);
    expect(journal.nodeMessages).toEqual([{ flowId: 'flow-1', nodeKey: 'recipe', content: message }]);
  });

  it('the superseded finalize still wins — the outer catch answers RunSupersededError before the reply branch', async () => {
    const node = nodeRow({ status: 'done', attemptId: null, output: { branch: 'x' } });
    const { support, journal } = supportStub(node);
    const replyNode = new ReplyNode(
      async () => ({ status: 'done', output: {}, event: 'unreachable', reply: '' }),
      support,
      runnerStub()
    );

    const outcome = await replyNode.runExecute(freshCtx(), {
      input: {},
      prompt: 'check the costs',
      agent: { name: 'Recipe run' },
      label: 'Recipe',
      finalize: async () => {
        throw new RunSupersededError(node.id, node.status, 'att-1');
      },
    });

    expect(outcome.event).toBe('Recipe superseded');
    expect(journal.nodeMessages).toEqual([]);
  });
});

describe('replayReplyEnvelope — the recover() replay branch (agent-converse-input-wait §3.5, R5)', () => {
  const recordedReplyResult = (message: string): AgentRunResult => ({
    status: 'finished',
    result: `{"reply": {"message": "${message}"}}`,
  });

  it('a recorded reply envelope applies the waiting hold through the injected applyOutcome and recovers', async () => {
    const node = nodeRow({ status: 'running', attemptId: 'att-1' });
    const applied: {
      outcome: RunOutcome;
      opts?: { note?: string; attemptId?: string | null; fenceSuperseded?: boolean };
    }[] = [];
    const applyOutcome = async (
      _ctx: FlowCtx,
      outcome: RunOutcome,
      opts?: { note?: string; attemptId?: string | null; fenceSuperseded?: boolean }
    ) => {
      void _ctx;
      applied.push({ outcome, opts });
      return outcome;
    };

    const result = await replayReplyEnvelope({
      applyOutcome,
      ctx,
      node,
      result: recordedReplyResult('Which invoice should I validate?'),
      note: 'recovered: agent finished during the restart',
      label: 'Recipe',
    });

    expect(result).toEqual({ kind: 'recovered' });
    // the SAME waiting shape the live hold built — same event wording, same
    // reply — and the recovery note handed to applyOutcome for the event
    expect(applied).toEqual([
      {
        outcome: {
          status: 'waiting',
          output: {},
          event: 'Recipe asked the developer',
          reply: 'Which invoice should I validate?',
        },
        // T05: the snapshot attempt token rides the replay (fenced hold)
        opts: { note: 'recovered: agent finished during the restart', attemptId: 'att-1', fenceSuperseded: true },
      },
    ]);
  });

  it('a recorded result that is not a reply envelope returns null — recover() falls through', async () => {
    const applied: RunOutcome[] = [];
    const applyOutcome = async (_ctx: FlowCtx, outcome: RunOutcome): Promise<RunOutcome> => {
      void _ctx;
      applied.push(outcome);
      return outcome;
    };

    const result = await replayReplyEnvelope({
      applyOutcome,
      ctx,
      node: nodeRow(),
      result: { status: 'finished', result: '{"plan": "# the plan body"}' },
      note: 'recovered: agent finished during the restart',
      label: 'Recipe',
    });

    expect(result).toBeNull();
    expect(applied).toEqual([]);
  });

  it('a null or unparseable recorded result returns null', async () => {
    const applied: RunOutcome[] = [];
    const applyOutcome = async (_ctx: FlowCtx, outcome: RunOutcome): Promise<RunOutcome> => {
      void _ctx;
      applied.push(outcome);
      return outcome;
    };

    const noResult = await replayReplyEnvelope({
      applyOutcome,
      ctx,
      node: nodeRow(),
      result: { status: 'finished' },
      note: 'recovered: agent finished during the restart',
      label: 'Recipe',
    });
    const noJson = await replayReplyEnvelope({
      applyOutcome,
      ctx,
      node: nodeRow(),
      result: { status: 'finished', result: 'the agent rambled with no json at all' },
      note: 'recovered: agent finished during the restart',
      label: 'Recipe',
    });

    expect(noResult).toBeNull();
    expect(noJson).toBeNull();
    expect(applied).toEqual([]);
  });
});
