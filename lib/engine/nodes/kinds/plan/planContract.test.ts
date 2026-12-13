/**
 * PlanOutputContract — the parse half of the contract (the three standard
 * failures: no_json / agent_reported / schema_mismatch with the issue payload)
 * plus the whole-outcome shape. The whole outcome here uses a stub store.
 * Isolated temp SQLite DB per AGENTS.md §1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-plan-contract-')), 'test.db');

await import('../../registry');
const { PlanOutputContract } = await import('./planContract');
const { PlanResponse } = await import('./schema');
const { AGENT_OUTPUT_ERROR, AgentOutputError } = await import('../../shared/agent/outputError/outputErrorExports');
import type { AgentOutputError as AgentOutputErrorT } from '../../shared/agent/outputError/outputErrorExports';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { PlanStore } from './planStore';
import { PlanTurnKind } from './constants/planTurn';

/** The agent's error envelope, as the directive advertises it. */
const envelope = (reason: string) => JSON.stringify({ output_error: { code: 'blocked', reason } });

const makeContract = () => {
  const saved: {
    kind?: string;
    content?: string;
    meta?: unknown;
    text?: string;
    planMeta?: unknown;
  }[] = [];
  const support = {
    nodeByKey: () => ({ id: 'node-1', node_key: 'plan', status: 'awaiting_approval' }),
    saveArtifact: (_nodeId: string, _flowId: string, kind: string, content: string, meta?: unknown) => {
      saved.push({ kind, meta, content });
      return { id: 'art_new', version: 7 };
    },
    requiresApproval: () => Promise.resolve(false),
  } as unknown as NodeSupport;
  const store = {
    // no previous version in this stubbed world — provenance records version 0
    latestPlan: () => null,
    persistPlan: (args: { text: string; planMeta: unknown }) => {
      saved.push({ text: args.text, planMeta: args.planMeta });
      return { art: { id: 'art_new', version: 7 }, stepCount: 2 };
    },
  } as unknown as PlanStore;
  const runner = {
    executeRun: () => {
      throw new Error('retry should not start an agent in this test');
    },
    startAgent: () => {
      throw new Error('retry should not start an agent in this test');
    },
  } as unknown as AgentRunner;
  const contract = new PlanOutputContract(support, store, runner, 'Plan');
  return { contract, saved };
};

const ctx = { flow: { id: 'flow-1' } } as unknown as FlowCtx;
const node = { id: 'node-1', node_key: 'plan', status: 'awaiting_approval' } as unknown as NodeRow;

describe('PlanOutputContract.parse — the three standard failures', () => {
  const parse = (text: string) => makeContract().contract.parse(text, PlanResponse);

  it('no JSON at all → no_json, with the response excerpt in the payload', () => {
    let err: AgentOutputErrorT | null = null;
    try {
      parse('not json');
    } catch (e) {
      err = e as AgentOutputErrorT;
    }
    expect(err).not.toBeNull();
    expect(err?.code).toBe(AGENT_OUTPUT_ERROR.NO_JSON);
    expect(err?.message).toContain('no JSON');
  });

  it('the agent error envelope → agent_reported; the agent reason is the headline', () => {
    expect(() => parse(envelope('the ticket is missing acceptance criteria'))).toThrow(AgentOutputError);
    try {
      parse(envelope('the ticket is missing acceptance criteria'));
      throw new Error('expected a throw');
    } catch (e) {
      const err = e as AgentOutputErrorT;
      expect(err.code).toBe(AGENT_OUTPUT_ERROR.AGENT_REPORTED);
      expect(err.message).toContain('the ticket is missing acceptance criteria');
    }
  });

  it('schema violation → schema_mismatch; the first issue leads and all ride the payload', () => {
    try {
      parse(JSON.stringify({ markdown: '# P', steps: [] }));
      throw new Error('expected a throw');
    } catch (e) {
      const err = e as AgentOutputErrorT;
      expect(err.code).toBe(AGENT_OUTPUT_ERROR.SCHEMA_MISMATCH);
      expect(err.message).toBe(err.detail.issues[0]?.message);
      expect(err.detail.issues.length).toBeGreaterThan(0);
    }
  });

  it('a valid plan parses through the whole contract', () => {
    expect(parse(JSON.stringify({ markdown: '# P', steps: [{ title: 'T', detail: '', files: [] }] }))).toEqual({
      markdown: '# P',
      steps: [{ title: 'T', detail: '', files: [] }],
    });
  });
});

describe('PlanOutputContract.applyTurnResult (whole publish)', () => {
  it('awaits approval with the fresh artifact version; persist + sync happen in the store', async () => {
    const { contract, saved } = makeContract();
    const { outcome } = await contract.applyTurnResult(
      ctx,
      node,
      PlanTurnKind.Whole,
      'fb',
      JSON.stringify({
        reply: 'done',
        plan: {
          markdown: '# P',
          steps: [{ id: 's1', title: 'T', detail: '', files: [] }],
        },
      })
    );
    if (!outcome) throw new Error('expected plan-bearing outcome');
    // the outcome finishes done — the central approval gate (applyOutcome +
    // NodeApprovalPolicy) holds it, not the plan contract
    expect(outcome.status).toBe('done');
    expect(outcome.output).toMatchObject({ latestArtifact: 'art_new', version: 7 });
    expect(outcome.event).toBe('plan v7 ready for review · 2 steps');
    expect(saved[0]?.text).toBe('# P');
    const persisted = saved[0] as { planMeta: { steps: { id: string }[] } };
    expect(persisted.planMeta.steps[0].id).toBe('s1');
  });
});

describe('PlanOutputContract.applyTurnResult', () => {
  it('parseTurnEnvelope accepts reply-only turns', () => {
    const { contract } = makeContract();
    expect(contract.parseTurnEnvelope(JSON.stringify({ reply: 'only chat' })).reply).toBe('only chat');
  });
});

describe('PlanOutputContract.recoverOutcome — unified turns only', () => {
  it('returns null without planTurnKind on the recorded input', async () => {
    const { contract } = makeContract();
    await expect(
      contract.recoverOutcome(ctx, node, { status: 'error', result: 'garbage' } as never)
    ).resolves.toBeNull();
  });
});
