import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../db/app');
const { FlowApprovalService } = await import('./flowApprovalService');
const { ConflictError } = await import('../../errors');
const { NODE_STATUS } = await import('../constants/nodeStatus');

/**
 * FlowApprovalService — the approval paths' own contract (step-02 carve-out):
 * the generic `approveNode` for EVERY kind (node-trigger-approval-split plan
 * §3.2 — the declared `approve` transition whose from-set is the step-06
 * duplicate fence), the shared release-downstream block with its
 * "first downstream node the engine will actually start" attribution, and the
 * effect consult. The end-to-end approve flows are covered by the engine
 * tests (sdlcHappyPath, genericApprovalGate, planChatToGate).
 */
type ApprovalHost = import('./types/approvalHost').ApprovalHost;
type TriggerResult = import('../runtime/triggers/types/triggerGateway').TriggerResult;

const SKIP: TriggerResult = { started: false, skipped: true, reason: 'skipped_duplicate_trigger' };

const seedNode = async (flowId: string, nodeKey: string, status: string): Promise<void> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`,
    'generic',
    flowId.toUpperCase(),
    'approval test',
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
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,'agent',$4,now(),now())`,
    db.uid('node_'),
    flowId,
    nodeKey,
    status
  );
};

const makeHost = (over: Partial<ApprovalHost> = {}): ApprovalHost => ({
  defOf: async () => ({ capabilities: {} }) as never,
  graph: async () => null,
  ctx: async () => {
    throw new Error('not used');
  },
  transitionTrigger: async () => ({ started: true }) as TriggerResult,
  bg: () => {},
  advanceFrom: async () => {},
  advanceEdges: async () => {},
  runEffect: async () => false,
  ...over,
});

describe('FlowApprovalService', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('approveNode accepts every kind — a built-in def approves like a declarative one', async () => {
    const flowId = 'flw_ap_4b';
    await seedNode(flowId, 'build', NODE_STATUS.AWAITING_APPROVAL);
    const applied: string[] = [];
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () => ({ key: 'build', capabilities: {} }) as never,
        transitionTrigger: async params => {
          applied.push(`${params.nodeKey}:${params.key}`);
          return { started: true } as TriggerResult;
        },
      })
    );
    const result = await service.approveNode(flowId, 'build');
    expect(result).toEqual({ started: true });
    expect(applied).toEqual(['build:approve']);
  });

  it('approveNode skips a node that is not awaiting approval without releasing downstream', async () => {
    const flowId = 'flw_ap_5';
    await seedNode(flowId, 'agent', NODE_STATUS.DONE);
    let bgCalls = 0;
    let advanced = 0;
    const service = new FlowApprovalService(
      makeHost({
        transitionTrigger: async () => SKIP,
        bg: () => {
          bgCalls += 1;
        },
        advanceEdges: async () => {
          advanced += 1;
        },
      })
    );
    const result = await service.approveNode(flowId, 'agent');
    // the approve transition's from-set is the fence — a non-awaiting node
    // loses it and the service returns the typed skip without a release
    expect(result).toEqual(SKIP);
    expect(bgCalls).toBe(0);
    expect(advanced).toBe(0);
  });

  it('approveNode consults the registered effects on a won approve; a claimed follow-on skips the release', async () => {
    const flowId = 'flw_ap_8';
    await seedNode(flowId, 'agent', NODE_STATUS.AWAITING_APPROVAL);
    const consulted: Array<{ lifecycle: string; defKey: string; status: string; nodeKey: string }> = [];
    let advanced = 0;
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () => ({ key: 'tmpl_agent_1', capabilities: {} }) as never,
        runEffect: async (lifecycle, ctx) => {
          consulted.push({ lifecycle, defKey: ctx.defKey, status: ctx.status ?? '', nodeKey: ctx.nodeKey });
          return true;
        },
        advanceEdges: async () => {
          advanced += 1;
        },
      })
    );
    await service.approveNode(flowId, 'agent');
    // the declarative wildcard's approval door (task 10): the AFTER_APPROVAL
    // lifecycle carries the node's identity and the approved status
    expect(consulted).toEqual([
      { lifecycle: 'afterApproval', defKey: 'tmpl_agent_1', status: 'approved', nodeKey: 'agent' },
    ]);
    // the effect claimed the follow-on (a verb ran) — it advances the edges
    // itself; the service must not double-run the release
    expect(advanced).toBe(0);
  });

  it('approveNode releases downstream when no effect claims the won approve (the pre-wildcard behavior)', async () => {
    const flowId = 'flw_ap_9';
    await seedNode(flowId, 'agent', NODE_STATUS.AWAITING_APPROVAL);
    let effectRuns = 0;
    const captured: { fn?: () => Promise<void> } = {};
    const released: string[] = [];
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () => ({ capabilities: {} }) as never,
        runEffect: async () => {
          effectRuns += 1;
          return false;
        },
        bg: (_flowId, nodeKey, fn) => {
          expect(nodeKey).toBe('agent');
          captured.fn = fn;
        },
        advanceEdges: async (_flowId, fromKey) => {
          released.push(fromKey);
        },
      })
    );
    await service.approveNode(flowId, 'agent');
    expect(effectRuns).toBe(1);
    if (captured.fn) await captured.fn();
    expect(released).toEqual(['agent']);
  });

  it('releaseDownstream attributes the follow-on run to the first downstream node the engine will actually start', async () => {
    const flowId = 'flw_ap_10';
    await seedNode(flowId, 'agent', NODE_STATUS.AWAITING_APPROVAL);
    const attributed: (string | null)[] = [];
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () => ({ capabilities: {} }) as never,
        // agent → manual (stop) and agent → debounced-comments listener: the
        // manual node never starts, the listener does — the attribution mirrors
        // entryPositionStart's predicate and lands on the listener
        graph: async () =>
          ({
            edges: [
              { kind: 'next', from: 'agent', to: 'reviewer' },
              { kind: 'next', from: 'agent', to: 'listener' },
            ],
            byKey: new Map([
              ['agent', { trigger: { type: 'auto', waitForApproval: true } }],
              ['reviewer', { trigger: { type: 'manual' } }],
              ['listener', { trigger: { type: 'debounced', waitFor: 'comments' } }],
            ]),
          }) as never,
        bg: (_flowId, nodeKey) => {
          attributed.push(nodeKey);
        },
      })
    );
    await service.approveNode(flowId, 'agent');
    expect(attributed).toEqual(['listener']);
  });

  it('releaseDownstream falls back to the approving node when no downstream target auto-starts', async () => {
    const flowId = 'flw_ap_11';
    await seedNode(flowId, 'agent', NODE_STATUS.AWAITING_APPROVAL);
    const attributed: (string | null)[] = [];
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () => ({ capabilities: {} }) as never,
        graph: async () =>
          ({
            edges: [{ kind: 'next', from: 'agent', to: 'reviewer' }],
            byKey: new Map([['reviewer', { trigger: { type: 'manual' } }]]),
          }) as never,
        bg: (_flowId, nodeKey) => {
          attributed.push(nodeKey);
        },
      })
    );
    await service.approveNode(flowId, 'agent');
    expect(attributed).toEqual(['agent']);
  });

  it('chooseNode rejects a node that is not a decision', async () => {
    const flowId = 'flw_ap_6';
    await seedNode(flowId, 'agent', NODE_STATUS.AWAITING_APPROVAL);
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () => ({ capabilities: {} }) as never,
      })
    );
    await expect(service.chooseNode(flowId, 'agent', ['fix'])).rejects.toThrow(/not a decision node/);
  });

  it('chooseNode does not release downstream when applyChoice loses the race (T21)', async () => {
    const flowId = 'flw_ap_12';
    await seedNode(flowId, 'decide', NODE_STATUS.AWAITING_APPROVAL);
    let bgCalls = 0;
    const service = new FlowApprovalService(
      makeHost({
        defOf: async () =>
          ({
            key: 'decide',
            capabilities: {},
            applyChoice: async () => {
              throw new ConflictError('decide is not waiting for a branch choice');
            },
          }) as never,
        ctx: async () => ({}) as never,
        bg: () => {
          bgCalls += 1;
        },
      })
    );
    // releaseDownstream runs only after applyChoice returns (chooseNode
    // awaits it first) — a ConflictError from the lost CAS therefore
    // prevents the release entirely
    await expect(service.chooseNode(flowId, 'decide', ['fix'])).rejects.toThrow(ConflictError);
    expect(bgCalls).toBe(0);
  });

  it('chooseNode rejects a node that is not waiting for a branch choice', async () => {
    const flowId = 'flw_ap_7';
    await seedNode(flowId, 'agent', NODE_STATUS.DONE);
    const service = new FlowApprovalService(makeHost());
    await expect(service.chooseNode(flowId, 'agent', ['fix'])).rejects.toThrow(ConflictError);
  });
});
