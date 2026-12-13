/**
 * PlanTriggerPlanner — the plan kind's engine-trigger materialization
 * (node-trigger-approval-split plan §9): the auto start's run input carries
 * the INITIAL plan prompt built by the chat first-turn builder
 * (`PlanPromptBuilder.whole`) over the shared bootstrap-turn input, marks the
 * `autoStart` guard `PlanNode.run` requires, and fails a task-less flow with
 * the typed input-contract violation instead of a silent empty prompt.
 *
 * All collaborators are stubs — no DB dependency beyond module import
 * (isolated temp DB, §1).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-plan-trigger-')), 'test.db');

await import('../../registry');
const { PlanTriggerPlanner } = await import('./planTriggerPlanner');
const { PlanPromptBuilder } = await import('./planPrompt');
const { planBootstrapTurnInput } = await import('./utils/bootstrapTurnInput');
const { InputContractError } = await import('../../../errors/inputContractError');
const { EVENT_KIND } = await import('../../../constants/vocabulary');
const { NODE_STATUS } = await import('../../../constants/nodeStatus');
import type { PlanContextBlocks } from './planContext';
import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';

const node = { id: 'node-1', nodeKey: 'plan' } as unknown as NodeRow;

const makePlanner = () => {
  const ctxHelper = {
    taskContext: () => 'TASK',
    taskLabel: () => 'Label',
    taskPromptVars: () => ({ 'task.context': 'TASK', 'task.type': 'Label' }),
    execMode: () => 'cloud',
  } as unknown as FlowContextHelper;
  const context = { assemble: async () => 'CTX' } as unknown as PlanContextBlocks;
  const emitCalls: { type: string; message: string; data?: Record<string, unknown> }[] = [];
  const support = {
    emit: async (_flowId: string, _nodeId: string, type: string, message: string, data?: Record<string, unknown>) => {
      emitCalls.push({ type, message, data });
    },
  } as unknown as NodeSupport;
  return {
    planner: new PlanTriggerPlanner(support, new PlanPromptBuilder(ctxHelper, context)),
    builder: new PlanPromptBuilder(ctxHelper, context),
    emitCalls,
  };
};

const ctxWith = (task: Record<string, unknown>): FlowCtx => ({ flow: { id: 'flow-1' }, task }) as unknown as FlowCtx;

const TASK_CTX = ctxWith({ key: 'T-1', summary: 'a task' });

describe('PlanTriggerPlanner — triggerRuns (node-trigger-approval-split plan §9)', () => {
  it('materializes the SAME prompt the chat first turn builds from the configured body', async () => {
    const { planner, builder } = makePlanner();
    const [run] = await planner.triggerRuns(TASK_CTX, node, 'Build the thing');

    // one source of truth: the chat bootstrap shape through the same builder
    const expected = await builder.whole(TASK_CTX, node, planBootstrapTurnInput('Build the thing'));
    expect(run?.input).toMatchObject({
      prompt: expected,
      promptIsBody: false,
      autoStart: true,
      turnUserMessage: 'Build the thing',
      previousStatus: NODE_STATUS.PENDING,
    });
    // the configured body and the assembled context block both flowed in —
    // the task context rides the context assembly (the E2E pins the real
    // task block), the body override rides the template's body slot
    expect(run?.input).toHaveProperty('prompt', expect.stringContaining('Build the thing'));
    expect(run?.input).toHaveProperty('prompt', expect.stringContaining('CTX'));
  });

  it('with no configured body, the default plan template body is materialized (never an empty prompt)', async () => {
    const { planner, builder } = makePlanner();
    const [run] = await planner.triggerRuns(TASK_CTX, node, null);

    const expected = await builder.whole(TASK_CTX, node, planBootstrapTurnInput(null));
    expect(run?.input).toMatchObject({ prompt: expected, autoStart: true, turnUserMessage: null });
    expect(typeof run?.input).toBe('object');
    const input = run?.input as { prompt: string };
    expect(input.prompt.trim().length).toBeGreaterThan(0);
  });

  it('a flow without task context fails loudly with the typed input-contract violation', async () => {
    const { planner, emitCalls } = makePlanner();
    const empty = ctxWith({ key: '  ', summary: '' });

    await expect(planner.triggerRuns(empty, node, 'body')).rejects.toThrow(InputContractError);
    await expect(planner.triggerRuns(empty, node, 'body')).rejects.toThrow(/input contract violation/);
    // one typed event per refused materialization (two calls above → two)
    expect(emitCalls.map(c => c.type)).toEqual([
      EVENT_KIND.INPUT_CONTRACT_VIOLATION,
      EVENT_KIND.INPUT_CONTRACT_VIOLATION,
    ]);
    expect(emitCalls[0]?.data).toMatchObject({ nodeKey: 'plan', field: 'task' });
  });
});
