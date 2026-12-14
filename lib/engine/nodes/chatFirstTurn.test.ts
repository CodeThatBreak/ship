/**
 * First-turn chat = prompt-body run (docs/make-agentic-node-consistent.md
 * Phase 1): the composer's first message on a never-run node IS the node's
 * prompt — review/resolve/pipeline/build map it into the typed
 * `promptIsBody` input the retired prompt modal produced, and internal blocks
 * re-append at run time; turns after a run stay the refine mapping
 * (instructions / guidance / feedback).
 *
 * Runs against the isolated dockerized Postgres test database (AGENTS.md §1 —
 * never a real database). Imports hoist — dynamic imports keep the registry's
 * evaluation order.
 */
import { describe, expect, it, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { uiCapabilities } from './shared/capabilities';

import { assignTestDatabase, resetTestDatabase } from '@/tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);

await import('./registry');
const { AgentTemplateNode } = await import('./kinds/agent/agentTemplateNode');
const { ReviewNode } = await import('./kinds/review/reviewNode');
const { ResolveNode } = await import('./kinds/resolve/resolveNode');
const { PipelineNode } = await import('./kinds/pipeline/pipelineNode');
const { BuildNode } = await import('./kinds/build/buildNode');
const { PlanNode } = await import('./kinds/plan/planNode');
const { gitHostRegistry } = await import('../ports/gitHost');
const { db } = await import('../../db/app');
const { branchStore } = await import('./kinds/build/branchStore');
const { RESOLVE_CHAT_HINT } = await import('./kinds/resolve/constants/chatHint');
const { PIPELINE_CHAT_HINT } = await import('./kinds/pipeline/constants/chatHint');
const { BUILD_CHAT_HINT } = await import('./kinds/build/constants/chatHint');
const { REVIEW_CHAT_HINT } = await import('./kinds/review/constants/chatHint');
type FlowCtx = import('./shared/runContext/types/flowContext').FlowCtx;
type FlowContextHelper = import('./shared/runContext/flowContextHelper').FlowContextHelper;
type NodeSupport = import('./shared/nodeSupport').NodeSupport;
type NodeRow = import('../../db/rows').NodeRow;
type AgentRunner = import('../harness/harnessExports').AgentRunner;
type GitHostResolver = import('../ports/gitHost').GitHostResolver;

// ── shared stubs ─────────────────────────────────────────────────────────────

const ctx: FlowCtx = {
  flow: {
    id: 'flw_ft',
    taskId: 'task_ft',
    name: 'first turn',
    status: 'active',
    executionMode: 'cloud',
    mrIid: 7,
    mrBranch: 'feature/x',
    repoUrl: 'https://gitlab.example/g/p',
  },
  task: {
    id: 'task_ft',
    type: 'generic',
    key: 'T-FT',
    summary: 'first turn contract',
    fields: {},
    status: 'open',
    issueType: 'story',
    priority: 'P2',
  },
  repo: { default_branch: 'main' },
} as unknown as FlowCtx;

/** Cloud-mode context helper — no worktree, no local git, a stubbed diff. */
const ctxHelper = {
  taskLabel: () => 'story',
  taskContext: () => 'T-FT context',
  taskPromptVars: () => ({ 'task.context': 'T-FT context', 'task.type': 'story' }),
  execMode: () => 'cloud',
  localPath: () => undefined,
  requireRunCwd: () => undefined,
  makeDiff: async () => ({ raw: 'diff raw', stat: '+1 -1' }),
  // agent nodes now pin a base SHA by default (the diff fact is on by default);
  // a cloud stub has no local checkout to resolve it from
  baseShaOf: async () => null,
  headShaOf: async () => null,
} as unknown as FlowContextHelper;

const nodeRow = (over: Partial<NodeRow> = {}): NodeRow =>
  ({
    id: 'node_ft',
    flow_id: ctx.flow.id,
    node_key: 'review',
    type: 'review',
    status: 'pending',
    attempt_id: null,
    agent_id: null,
    agent_ref: null,
    session_id: null,
    label: null,
    config: null,
    join_mode: null,
    input: null,
    output: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...over,
  }) as NodeRow;

/** The attempt token a `sendChat` claim stamps on the row it flips to
 *  `running` — the claimed-context tests below model that row. */
const CLAIMED_ATTEMPT_ID = 'att_ft';

/** A row `sendChat` has already claimed: live status `running`, no output yet
 *  on a first turn. Pair with {@link claimedCtx} carrying the pre-claim
 *  status — exactly the state production `chat()` sees (T12). */
const claimedRow = (over: Partial<NodeRow> = {}): NodeRow =>
  nodeRow({ status: 'running', attemptId: CLAIMED_ATTEMPT_ID, ...over });

/** A ctx marked the way `AgentRunNode.turn()` marks it for a claimed turn. */
const claimedCtx = (previousStatus: string, base: FlowCtx = ctx): FlowCtx => ({
  ...base,
  turnClaim: { previousStatus },
});

interface Journal {
  startAgentInputs: { prompt: string; mode: string; followUpOn: string | null; model: string | null }[];
  labels: string[];
  nodePatches: Record<string, unknown>[];
}

const newJournal = (): Journal => ({
  startAgentInputs: [],
  labels: [],
  nodePatches: [],
});

/** Runner stub: answers one turn per entry in `resolutions`, journals both the
 *  startAgent inputs and the run labels. */
const stubRunner = (j: Journal, responses: string[]): AgentRunner =>
  ({
    startAgent: (_c: FlowCtx, input: unknown) => {
      j.startAgentInputs.push(input as never);
      return Promise.resolve({ agentId: 'agent_1', runId: 'run_1' });
    },
    executeRun: (_c: FlowCtx, _n: string, start: () => Promise<unknown>, label: string) => {
      j.labels.push(label);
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
  }) as unknown as AgentRunner;

/** Support stub: one fabricated node row; everything the run paths touch is
 *  journaled instead of persisted. */
const stubSupport = (j: Journal, node: NodeRow, opts: { openComments?: unknown[] } = {}): NodeSupport =>
  ({
    nodeByKey: () => node,
    setNode: (_id: string, patch: Record<string, unknown>) => {
      j.nodePatches.push(patch);
    },
    heartbeatLeases: () => {},
    // the step-02 authority delegates journal in the same patch shape
    applyTransition: (
      _f: string,
      _k: string,
      _key: string,
      o?: { toStatus?: string; patch?: Record<string, unknown> }
    ) => {
      j.nodePatches.push({ status: o?.toStatus, ...(o?.patch ?? {}) });
      return true;
    },
    // the attempt-fenced revert a claimed hint path lands on a claimed row
    applyTransitionFenced: (params: { key: string; toStatus?: string; attemptId?: string }) => {
      j.nodePatches.push({ status: params.toStatus, key: params.key, attemptId: params.attemptId, fenced: true });
    },
    publishOutcome: (p: { outcome: { status: string; output: Record<string, unknown>; agentId?: string | null } }) => {
      j.nodePatches.push({ status: p.outcome.status, output: p.outcome.output, agent_id: p.outcome.agentId ?? null });
    },
    lastAgentId: () => 'agent_1',
    emit: () => {},
    emitLifecycle: () => {},
    saveArtifact: () => ({ id: 'art_stub_1' }),
    // the completion batch (step 06) runs its writes through the support
    // transaction — the stub executes the batch inline against the journal
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
    setFlowBranch: () => {},
    latestArtifact: () => null,
    nodeStatus: () => 'running',
    nodeAttemptId: () => node.attemptId ?? null,
    branchMrIid: () => null,
    openComments: () => opts.openComments ?? [],
    // resolve effect application + prompt markers
    agentReplies: () => [],
    resolveComments: () => {},
    recordAgentReply: () => {},
    // the central approval gate (applyOutcome consults it; the stub never holds)
    requiresApproval: () => Promise.resolve(false),
  }) as unknown as NodeSupport;

/** The run input blobs execute()/markRunning recorded, parsed. */
const recordedInputs = (j: Journal): Record<string, unknown>[] =>
  j.nodePatches
    .filter(p => typeof p.input === 'string')
    .map(p => JSON.parse(p.input as string) as Record<string, unknown>);

/**
 * Advance the resolve run past `detectCodeChange`'s re-check delay (a real
 * 5s sleep is pointless under test): the chat promise runs while fake timers
 * let the re-check fire immediately. The async support layer hops real I/O
 * between timer firings and schedules its timers late, so keep advancing the
 * clock until the chat settles — a single advance can miss a timer the
 * pending chain schedules after the advance already returned.
 */
const withResolvedTimers = async (fn: () => Promise<string>): Promise<string> => {
  vi.useFakeTimers();
  try {
    const pending = fn();
    for (;;) {
      const settled = await Promise.race([
        pending.then(
          () => true,
          () => true
        ),
        vi.advanceTimersByTimeAsync(5_000).then(() => false),
      ]);
      if (settled) return await pending;
    }
  } finally {
    vi.useRealTimers();
  }
};

// ── capabilities ─────────────────────────────────────────────────────────────

describe('capabilities — the composer-seam fields every agentic node publishes', () => {
  it('promptNode + startLabel ride the serializable UI projection', () => {
    for (const def of [new PlanNode(), new ReviewNode(), new ResolveNode(), new PipelineNode(), new BuildNode()]) {
      expect(def.capabilities.promptNode, def.key).toBe(def.key);
      expect(typeof def.capabilities.startLabel, def.key).toBe('string');
    }
  });
});

// ── review ──────────────────────────────────────────────────────────────────

describe('ReviewNode chat', () => {
  const make = (node: NodeRow, responses: string[]) => {
    const j = newJournal();
    const host = {
      getChanges: async () => ({
        changes: [{ oldPath: 'a.ts', newPath: 'a.ts', diff: '@@ -1 +1 @@' }],
        truncated: false,
      }),
      createComment: async () => ({}),
      createInlineComment: async () => ({}),
      getChangeRequest: async () => ({
        sha: 'sha_before',
        diffRefs: { baseSha: 'b', startSha: 's', headSha: 'h' },
      }),
    };
    const gitHosts = { forRepo: async () => host } as unknown as GitHostResolver;
    const def = new ReviewNode(stubSupport(j, node), stubRunner(j, responses), ctxHelper, gitHosts);
    return { def, j };
  };

  it('first turn on a never-run node: the message IS the prompt body (internal blocks re-append)', async () => {
    // production shape (T12): sendChat claimed pending -> running, so the
    // live row reads running and only the turnClaim marker knows better
    const { def, j } = make(claimedRow(), ['hello']);
    await def.chat(claimedCtx('pending'), 'Focus on the auth module and check the error paths.');
    expect(j.labels).toEqual(['review']);
    expect(j.startAgentInputs[0]?.mode).toBe('agent');
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    // the message rides the USER body...
    expect(turn.prompt).toContain('Focus on the auth module and check the error paths.');
    // ...and the run data re-appends after it (promptIsBody semantics)
    expect(turn.prompt).toContain('T-FT context');
    expect(turn.prompt).toContain('@@ -1 +1 @@');
  });

  it('the recorded first-turn input blob is the prompt-body shape', async () => {
    const { def, j } = make(claimedRow(), ['hello']);
    await def.chat(claimedCtx('pending'), 'Focus on the auth module.');
    expect(recordedInputs(j)[0]).toMatchObject({ promptIsBody: true, instructions: null });
  });

  it('a failed node with no output is still a first turn (the retry is a fresh body run)', async () => {
    const { def, j } = make(claimedRow(), ['hello']);
    await def.chat(claimedCtx('failed'), 'Retry the review with a stricter focus.');
    expect((j.startAgentInputs[0] as unknown as { prompt: string }).prompt).toContain(
      'Retry the review with a stricter focus.'
    );
    expect(recordedInputs(j)[0]).toMatchObject({ promptIsBody: true });
  });

  it('second turn after a run: the message is the instructions refine, no prompt body', async () => {
    const { def, j } = make(nodeRow({ status: 'done', output: { comments: 2 }, agentId: 'agent_prev' }), ['hello']);
    await def.chat(ctx, 'Focus on naming');
    expect(recordedInputs(j)[0]).toMatchObject({
      instructions: 'Focus on naming',
      promptIsBody: false,
    });
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('Extra review focus from the developer: Focus on naming');
    expect(turn.prompt).toContain('@@ -1 +1 @@'); // diff run data still present
  });

  it('B2: an unresolvable first turn answers the levers hint — claim reverts, no run', async () => {
    const j = newJournal();
    const def = new ReviewNode(stubSupport(j, claimedRow()), stubRunner(j, ['hello']), ctxHelper);
    // no flow MR and no branch fact with one — the resolver probe throws
    const reply = await def.chat(
      claimedCtx('pending', { ...ctx, flow: { ...ctx.flow, mrIid: null, mrBranch: null } }),
      'review it'
    );
    expect(reply).toBe(REVIEW_CHAT_HINT);
    expect(j.startAgentInputs).toHaveLength(0);
    expect(j.labels).toEqual([]);
    // the sendChat claim is handed back to its pre-claim status, fenced
    expect(j.nodePatches).toEqual([
      { status: 'pending', key: 'chatRevert', attemptId: CLAIMED_ATTEMPT_ID, fenced: true },
    ]);
  });
});

// ── resolve ─────────────────────────────────────────────────────────────────

describe('ResolveNode chat', () => {
  const openComment = () => ({
    id: 'c1',
    discussion_id: 'd1',
    body: 'Rename the badly named variable.',
    file_path: 'a.ts',
    line: 2,
  });

  /** The contract-shaped stub response the resolve step now requires (§3). */
  const contractResponse = () =>
    JSON.stringify({
      summary: 'rename done',
      codeChanged: false,
      decisions: [{ id: 'c1', action: 'answered', reply: 'renamed in the last commit', resolve: false }],
    });

  // resolve's state capture and effect application go through the injected
  // gitHostResolver — point its registry default at a stub host for the test repo
  beforeEach(() => {
    vi.spyOn(gitHostRegistry, 'forRepo').mockResolvedValue({
      getChangeRequest: async () => ({ sha: 'sha_before' }),
      replyToComment: async () => ({ id: 'gl_note_1', author: 'devflow-bot', createdAt: new Date().toISOString() }),
      resolveComment: async () => {},
    } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const make = (node: NodeRow) => {
    const j = newJournal();
    const def = new ResolveNode(
      stubSupport(j, node, { openComments: [openComment()] }),
      stubRunner(j, [contractResponse()]),
      ctxHelper
    );
    return { def, j };
  };

  it('first turn on a never-run node: the message IS the prompt body with the comments re-appended', async () => {
    const { def, j } = make(claimedRow({ nodeKey: 'resolve', type: 'resolve' }));
    const reply = await withResolvedTimers(() => def.chat(claimedCtx('pending'), 'Start with the auth files.'));
    expect(j.labels).toEqual(['resolve']);
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('Start with the auth files.');
    expect(turn.prompt).toContain('Rename the badly named variable.'); // open-comments run data
    expect(recordedInputs(j)[0]).toMatchObject({ promptIsBody: true, instructions: null });
    expect(reply).toBe('rename done');
  });

  it('second turn after a run: the message is the instructions refine', async () => {
    const { def, j } = make(
      claimedRow({
        nodeKey: 'resolve',
        type: 'resolve',
        output: { resolved: 1 },
        agentId: 'agent_prev',
      })
    );
    await withResolvedTimers(() => def.chat(claimedCtx('done'), 'Also improve naming'));
    expect(recordedInputs(j)[0]).toMatchObject({
      instructions: 'Also improve naming',
      promptIsBody: false,
    });
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('Developer instructions: Also improve naming');
  });

  it('C-R2: an unresolvable first turn answers with the levers hint — claim reverts, no run', async () => {
    const j = newJournal();
    const def = new ResolveNode(
      stubSupport(j, claimedRow({ nodeKey: 'resolve', type: 'resolve' })),
      stubRunner(j, [contractResponse()]),
      ctxHelper
    );
    // no flow MR and no branch fact with one — the resolver probe throws
    const reply = await def.chat(claimedCtx('pending', { ...ctx, flow: { ...ctx.flow, mrIid: null } }), 'resolve it');
    expect(reply).toBe(RESOLVE_CHAT_HINT);
    expect(j.startAgentInputs).toHaveLength(0);
    expect(j.labels).toEqual([]);
    expect(j.nodePatches).toEqual([
      { status: 'pending', key: 'chatRevert', attemptId: CLAIMED_ATTEMPT_ID, fenced: true },
    ]);
  });
});

// ── pipeline ────────────────────────────────────────────────────────────────

describe('PipelineNode chat', () => {
  /** The gate's git host: a failed head pipeline (#77) that is superseded by
   *  a green #78 once the fix run has pushed (recorded in the journal) — the
   *  fix run is what records the assembled prompt. T16 grace semantics: an
   *  already-fixed pipeline is never re-fixed or re-read as the watched
   *  pipeline; the gate waits for the NEW head the fix push creates. A short
   *  poll interval keeps the post-fix re-read inside the test timeout. */
  const make = (node: NodeRow) => {
    const j = newJournal();
    const router = { forRepo: async () => host } as unknown as GitHostResolver;
    const host = {
      getChangeRequest: async () =>
        j.startAgentInputs.length > 0
          ? { headPipeline: { id: 78, status: 'success' } }
          : { headPipeline: { id: 77, status: 'failed' } },
      getPipeline: async (_repoUrl: string, id: number) => ({ id, status: id === 77 ? 'failed' : 'success' }),
      listPipelineJobs: async () => [{ id: 1, name: 'test', status: 'failed' }],
      getJobTrace: async () => 'boom. Implementation error',
    };
    const def = new PipelineNode(
      // make(node): the node row carries a short poll interval (the gate
      // sleeps one interval between the fix push and the head re-read)
      stubSupport(j, { ...node, config: { poll_interval_sec: 1 } } as NodeRow),
      stubRunner(j, ['fixed the pipeline']),
      ctxHelper,
      router
    );
    return { def, j };
  };

  it('first turn on a never-run gate: the message IS the fix-run prompt body', async () => {
    const { def, j } = make(claimedRow({ nodeKey: 'pipeline', type: 'pipeline' }));
    const reply = await def.chat(claimedCtx('pending'), 'Sketch a fix for the failing test job.');
    expect(j.labels[0]).toContain('pipeline fix');
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('Sketch a fix for the failing test job.');
    // the gate's run data re-appends: the failed-pipeline rules + job logs
    expect(turn.prompt).toContain('The CI/CD pipeline #77 failed on branch feature/x');
    expect(turn.prompt).toContain('boom. Implementation error');
    expect(recordedInputs(j).some(r => r.promptIsBody === true)).toBe(true);
    expect(reply).toContain('succeeded');
  });

  it('second turn after a run: the message is the guidance refine', async () => {
    const { def, j } = make(
      claimedRow({
        nodeKey: 'pipeline',
        type: 'pipeline',
        output: { pipelineId: 77, status: 'success', fixes: 0 },
        input: { branchName: null, pipelineId: null, message: null, prompt: null, promptIsBody: false, model: null },
        agentId: 'agent_prev',
      })
    );
    await def.chat(claimedCtx('done'), 'Speed up the flaky test');
    expect(recordedInputs(j).some(r => r.message === 'Speed up the flaky test')).toBe(true);
    expect(j.labels[0]).toContain('pipeline fix');
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('Developer guidance: Speed up the flaky test');
  });

  it('C5/J5: an adopted-only flow (branch-fact MR, no flow MR) runs the first turn', async () => {
    // the flow's only MR lives in a branch-fact row — the resolver's unnamed
    // fallback (B2) reaches it, so the C5 probe must NOT refuse. The branch
    // row's FK needs its task + flow rows, so they are seeded here too.
    const flowId = 'flw_adopted_c5';
    await db.prisma.task.create({
      data: {
        id: 'task_adopted_c5',
        type: 'generic',
        key: 'T-ADOPT-C5',
        summary: 'adopted only',
        status: 'open',
        issueType: 'story',
        priority: 'P2',
      },
    });
    await db.prisma.flow.create({
      data: {
        id: flowId,
        taskId: 'task_adopted_c5',
        name: 'adopted only',
        status: 'active',
        executionMode: 'cloud',
        repoUrl: ctx.flow.repoUrl,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await branchStore.upsert(flowId, 'feat/adopted-c5', {
      mrIid: 51,
      gitBranch: 'feat/adopted-c5',
      status: 'done',
    });
    const { def, j } = make(claimedRow({ nodeKey: 'pipeline', type: 'pipeline' }));
    const reply = await def.chat(
      claimedCtx('pending', {
        ...ctx,
        flow: { ...ctx.flow, id: flowId, taskId: 'task_adopted_c5', mrIid: null, mrBranch: null },
      }),
      'Sketch a fix for the failing test job.'
    );
    expect(j.labels[0]).toContain('pipeline fix');
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    expect(turn.prompt).toContain('Sketch a fix for the failing test job.');
    expect(recordedInputs(j).some(r => r.promptIsBody === true)).toBe(true);
    expect(reply).toContain('succeeded');
  });

  it('H5: a first turn with no MR anywhere answers the levers hint — claim reverts, no run', async () => {
    const j = newJournal();
    const def = new PipelineNode(
      stubSupport(j, claimedRow({ nodeKey: 'pipeline', type: 'pipeline' })),
      stubRunner(j, []),
      ctxHelper,
      { forRepo: async () => ({}) } as unknown as GitHostResolver
    );
    // no flow MR and no branch fact with one — the resolver probe throws
    const reply = await def.chat(
      claimedCtx('pending', { ...ctx, flow: { ...ctx.flow, mrIid: null, mrBranch: null } }),
      'run now'
    );
    expect(reply).toBe(PIPELINE_CHAT_HINT);
    expect(j.startAgentInputs).toHaveLength(0);
    expect(j.labels).toEqual([]);
    expect(j.nodePatches).toEqual([
      { status: 'pending', key: 'chatRevert', attemptId: CLAIMED_ATTEMPT_ID, fenced: true },
    ]);
  });
});

// ── build ───────────────────────────────────────────────────────────────────

describe('BuildNode chat', () => {
  const planArtifact = { id: 'art_plan_ft', version: 3, content: '# Approved plan\n\nlogins.', meta: '{}' };

  const make = (node: NodeRow) => {
    const j = newJournal();
    const support = stubSupport(j, node) as NodeSupport & {
      latestArtifact: (...args: unknown[]) => unknown;
    };
    support.latestArtifact = (...args: unknown[]) =>
      Promise.resolve((args[2] as { nodeType?: string })?.nodeType === 'plan' ? planArtifact : null);
    const def = new BuildNode(support as NodeSupport, stubRunner(j, ['built it']), ctxHelper);
    return { def, j };
  };

  it('first turn on a never-run node: the message is the build body (the approved plan rides the input blob)', async () => {
    // production shape (T12): the claim flipped pending -> running first
    const { def, j } = make(claimedRow({ nodeKey: 'build', type: 'build' }));
    await def.chat(claimedCtx('pending'), 'Start with the API routes.');
    expect(j.labels).toEqual(['build']);
    const turn = j.startAgentInputs[0] as unknown as { prompt: string };
    // the build template is body-only (plan + checklist render inside it), so
    // the chat body run replaces the body wholesale — exactly the config
    // prompt_body overshoot (promptIsBody semantics, no internal blocks)
    expect(turn.prompt).toBe('Start with the API routes.');
    const recorded = recordedInputs(j)[0];
    // the approved plan + body + model recorded for retry fidelity
    expect(recorded).toMatchObject({
      promptIsBody: true,
      plan: '# Approved plan\n\nlogins.',
      prompt: 'Start with the API routes.',
    });
  });

  it('B2: a first turn with nothing materializable answers the levers hint — claim reverts, no run', async () => {
    const j = newJournal();
    // no plan artifact (the base stub's latestArtifact) and no build instance
    // `input_map` mapping — the materializability probe resolves null
    const support = stubSupport(j, claimedRow({ nodeKey: 'build', type: 'build' })) as NodeSupport & {
      nodeByType: (...args: unknown[]) => unknown;
    };
    support.nodeByType = () => Promise.resolve(null);
    const def = new BuildNode(support as NodeSupport, stubRunner(j, []), ctxHelper);
    const reply = await def.chat(claimedCtx('pending'), 'go');
    expect(reply).toBe(BUILD_CHAT_HINT);
    expect(j.startAgentInputs).toHaveLength(0);
    expect(j.labels).toEqual([]);
    // the sendChat claim (pending -> running) is handed back through the
    // declared chatRevert transition, attempt-fenced — the node is left in
    // its pre-claim status, not running until the lease expires
    expect(j.nodePatches).toEqual([
      { status: 'pending', key: 'chatRevert', attemptId: CLAIMED_ATTEMPT_ID, fenced: true },
    ]);
  });

  it('a claimed first turn on a failed node still runs the configured build body', async () => {
    const { def, j } = make(claimedRow({ nodeKey: 'build', type: 'build' }));
    await def.chat(claimedCtx('failed'), 'Start with the API routes.');
    expect(j.labels).toEqual(['build']);
    expect(recordedInputs(j)[0]).toMatchObject({ promptIsBody: true, prompt: 'Start with the API routes.' });
  });

  it('second turn after a run: the message is the feedback refine', async () => {
    const { def, j } = make(
      claimedRow({
        nodeKey: 'build',
        type: 'build',
        output: { branch: ctx.flow.mrBranch ?? '', latestArtifact: 'art_diff' },
        agentId: 'agent_prev',
      })
    );
    await def.chat(claimedCtx('awaiting_approval'), 'Please squash the commits');
    const recorded = recordedInputs(j)[0];
    expect(recorded).toMatchObject({ feedback: 'Please squash the commits', prompt: null });
    expect(removeUndefined(recorded)).not.toHaveProperty('promptIsBody', true);
    const turn = j.startAgentInputs[0] as unknown as { prompt: string; followUpOn: string | null };
    expect(turn.followUpOn).toBe('agent_prev');
    expect(turn.prompt).toContain('Please squash the commits');
  });
});

// ── declarative agent ────────────────────────────────────────────────────────

describe('AgentTemplateNode chat', () => {
  const make = (node: NodeRow, config: Record<string, unknown>, responses: string[]) => {
    const j = newJournal();
    const def = new AgentTemplateNode({ id: 'nt_ft', name: 'Test Agent', description: null, config }, 'agent_ft', {
      support: stubSupport(j, node),
      runner: stubRunner(j, responses),
      ctxHelper,
    });
    return { def, j };
  };

  const turn = (j: Journal) => j.startAgentInputs[0] as unknown as { prompt: string; followUpOn: string | null };

  it('first turn on a never-run node: the chat message IS the prompt body (body override, not a refine)', async () => {
    const { def, j } = make(claimedRow({ nodeKey: 'agent_ft', type: 'agent' }), {}, ['analysis done']);
    const reply = await def.chat(claimedCtx('pending'), 'Run the auth analysis');
    expect(j.labels).toContain('test agent');
    expect(turn(j).prompt).toContain('Run the auth analysis');
    expect(recordedInputs(j)[0]).toMatchObject({
      prompt: 'Run the auth analysis',
      prompt_source: 'modal',
    });
    expect(recordedInputs(j)[0]).not.toHaveProperty('feedback');
    expect(reply).toBe('analysis done');
  });

  it('json output keeps the RESPONSE FORMAT contract directive on the first-turn body', async () => {
    const config = {
      output: 'json',
      output_schema: {
        type: 'object',
        properties: { cost: { type: 'integer' } },
        required: ['cost'],
      },
    };
    const { def, j } = make(claimedRow({ nodeKey: 'agent_ft', type: 'agent' }), config, ['{"cost":1}']);
    await def.chat(claimedCtx('pending'), 'Estimate the cost');
    expect(turn(j).prompt).toContain('Estimate the cost');
    expect(turn(j).prompt).toContain('RESPONSE FORMAT');
    expect(recordedInputs(j)[0]).toMatchObject({ prompt_source: 'modal' });
  });

  it('second turn after a run: the message is the feedback refine with a follow-up session', async () => {
    const { def, j } = make(
      claimedRow({
        nodeKey: 'agent_ft',
        type: 'agent',
        output: { markdown: 'prior' },
        agentId: 'agent_prev',
      }),
      {},
      ['tightened']
    );
    await def.chat(claimedCtx('done'), 'Tighten the wording');
    expect(recordedInputs(j)[0]).toMatchObject({ feedback: 'Tighten the wording' });
    expect(recordedInputs(j)[0]).not.toHaveProperty('prompt');
    expect(recordedInputs(j)[0]).not.toHaveProperty('prompt_source');
    expect(turn(j).followUpOn).toBe('agent_1');
    expect(turn(j).prompt).toContain('Tighten the wording');
  });

  it('a failed node with no output is still a first turn', async () => {
    const { def, j } = make(claimedRow({ nodeKey: 'agent_ft', type: 'agent' }), {}, ['retried']);
    await def.chat(claimedCtx('failed'), 'Retry the analysis');
    expect(turn(j).prompt).toContain('Retry the analysis');
    expect(recordedInputs(j)[0]).toMatchObject({
      prompt: 'Retry the analysis',
      prompt_source: 'modal',
    });
  });

  it('a failed node that already published output takes the refine path', async () => {
    const { def, j } = make(
      claimedRow({
        nodeKey: 'agent_ft',
        type: 'agent',
        output: { markdown: 'partial' },
        agentId: 'agent_prev',
      }),
      {},
      ['refined']
    );
    await def.chat(claimedCtx('failed'), 'Fix the partial output');
    expect(recordedInputs(j)[0]).toMatchObject({ feedback: 'Fix the partial output' });
    expect(recordedInputs(j)[0]).not.toHaveProperty('prompt_source');
    expect(turn(j).followUpOn).toBe('agent_1');
  });

  it('capabilities: promptNode is the instance key and startLabel projects through uiCapabilities', () => {
    const { def } = make(nodeRow({ nodeKey: 'agent_ft', type: 'agent' }), {}, []);
    expect(def.capabilities.promptNode).toBe(def.key);
    expect(def.key).toBe('agent_ft');
    const ui = uiCapabilities(def.capabilities);
    expect(ui).not.toBeNull();
    expect(ui?.startLabel).toBe('Run agent');
    expect(ui?.promptNode).toBe(def.key);
  });
});

/** Drop undefined values so `not.toHaveProperty(k, true)` means "not true" even
 *  when the record omits the key. */
function removeUndefined(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, v]) => v !== undefined));
}
