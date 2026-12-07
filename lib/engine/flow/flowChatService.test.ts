import { testAll, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { FlowChatService } = await import('./flowChatService');
const { CHAT_DECLINED } = await import('../nodes/shared/constants/chatDeclined');
import type { ChatHost } from './types/chatHost';

type TriggerResult = import('../runtime/triggers/types/triggerGateway').TriggerResult;

const SKIP: TriggerResult = { started: false, skipped: true, reason: 'skipped_duplicate_trigger' };

/**
 * FlowChatService — the chat path's own contract (step-05 carve-out): the
 * `chatRefine` claim (whose atomic fence is the step-06 gateway door), the
 * §T4 role routing (decline without a refiner), the recorded user/assistant
 * messages, and the terminal contract (dispatch the post-terminal only when
 * THIS turn lands a NEW success terminal). The end-to-end chat flows are
 * covered by the engine tests (flowEngineChatAndManual, planChatToGate,
 * sdlcHappyPath).
 */
const seedFlow = async (flowId: string): Promise<void> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`,
    'generic',
    flowId.toUpperCase(),
    'chat test',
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

const makeHost = (over: Partial<ChatHost> = {}): ChatHost => ({
  defOf: async () => ({ key: 'agent', capabilities: {} }) as never,
  nodeStatus: async () => 'failed',
  claimTrigger: async () => ({ started: true, attemptId: 'attempt_1' }) as TriggerResult,
  bg: () => {},
  ctx: async () => ({}) as never,
  postTerminal: async () => {},
  ...over,
});

const assistantMessages = async (flowId: string): Promise<string[]> =>
  (
    await testAll<{ content: string }>(`SELECT content FROM messages WHERE flow_id=$1 AND role='assistant'`, flowId)
  ).map(m => m.content);

describe('FlowChatService', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('declines a node whose def has no chat refiner and claims through chatRefine', async () => {
    const flowId = 'flw_chat_1';
    await seedFlow(flowId);
    const claimed: string[] = [];
    const dispatched: string[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    const service = new FlowChatService(
      makeHost({
        claimTrigger: async params => {
          claimed.push(params.key);
          return { started: true, attemptId: 'attempt_1' } as TriggerResult;
        },
        bg: (_flowId, _nodeKey, fn) => {
          bgBody = fn;
        },
        postTerminal: async (_flowId: string, nodeKey: string) => {
          dispatched.push(nodeKey);
        },
      })
    );
    await service.sendChat(flowId, 'agent', 'hello');
    expect(claimed).toEqual(['chatRefine']);
    if (bgBody) await bgBody();
    expect(await assistantMessages(flowId)).toEqual([CHAT_DECLINED]);
    expect(dispatched).toEqual([]);
  });

  it('returns the skip result without a background turn when the claim loses', async () => {
    const flowId = 'flw_chat_4';
    await seedFlow(flowId);
    let bgCalls = 0;
    let dispatched = 0;
    const service = new FlowChatService(
      makeHost({
        claimTrigger: async () => SKIP,
        bg: () => {
          bgCalls += 1;
        },
        postTerminal: async () => {
          dispatched += 1;
        },
      })
    );
    const result = await service.sendChat(flowId, 'agent', 'hello');
    expect(result).toEqual(SKIP);
    expect(bgCalls).toBe(0);
    expect(dispatched).toBe(0);
  });

  it('dispatches the post-terminal when the turn lands a NEW success terminal', async () => {
    const flowId = 'flw_chat_2';
    await seedFlow(flowId);
    const dispatched: string[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    let calls = 0;
    const service = new FlowChatService(
      makeHost({
        // pre-claim failed → the refine lands done
        nodeStatus: async () => (++calls === 1 ? 'failed' : 'done'),
        defOf: async () =>
          ({
            key: 'agent',
            capabilities: { refinable: true },
            chat: async () => 'x',
            turn: async () => 'fixed',
          }) as never,
        bg: (_flowId, _nodeKey, fn) => {
          bgBody = fn;
        },
        postTerminal: async (_flowId: string, nodeKey: string) => {
          dispatched.push(nodeKey);
        },
      })
    );
    await service.sendChat(flowId, 'agent', 'make it pass');
    if (bgBody) await bgBody();
    expect(await assistantMessages(flowId)).toEqual(['fixed']);
    expect(dispatched).toEqual(['agent']);
  });

  it("never re-dispatches an already-successful node's refine turn", async () => {
    const flowId = 'flw_chat_3';
    await seedFlow(flowId);
    const dispatched: string[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    const service = new FlowChatService(
      makeHost({
        // pre-claim done → done-to-done refine must not re-advance
        nodeStatus: async () => 'done',
        defOf: async () =>
          ({ key: 'agent', capabilities: { refinable: true }, chat: async () => 'x', turn: async () => 'ok' }) as never,
        bg: (_flowId, _nodeKey, fn) => {
          bgBody = fn;
        },
        postTerminal: async (_flowId: string, nodeKey: string) => {
          dispatched.push(nodeKey);
        },
      })
    );
    await service.sendChat(flowId, 'agent', 'follow-up question');
    if (bgBody) await bgBody();
    expect(dispatched).toEqual([]);
  });
});
