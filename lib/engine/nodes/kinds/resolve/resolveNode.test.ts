/**
 * ResolveNode behaviors beyond the chat seam (chatFirstTurn.test.ts owns
 * those): the §6 contract retry (ONE feedback follow-up on the same session,
 * then a failed node), §6A push-state verification (the `unknown` error path)
 * and the engine push (§6A: local_only flush at finalize, the push-failure
 * taxonomy — hook ⇒ one fix turn, rebase ⇒ one rebase turn, denied/infra
 * degrade; an exhausted repair publishes a work-preserving FAILED outcome and
 * never throws (F-R6/R8); a denied push never spends a repair turn (F-R7);
 * a failed pre-run flush never blocks the run (F-R10); a permanent host-auth
 * failure on effects fails the outcome with the token/scope copy (F-R18)),
 * cloud mode verifying on MR-head movement alone, and restart recovery
 * completing the remaining ledgered effects (§6 layer 4).
 *
 * Runs against an isolated temp SQLite DB with real `NodeSupport` rows — the
 * node reads the artifact ledger back — and a stubbed `AgentRunner` riding
 * the same seam production code uses (agentNode.test.ts precedent; AGENTS.md
 * §1 — never a real database). Imports hoist — dynamic imports keep the
 * evaluation order.
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);
// registry first — it pulls the node kinds (and their prompt assemblies) in
// ahead of everything else; direct kind imports later then hit a live module
await import('../../registry');
const { NodeSupport } = await import('../../shared/nodeSupport');
const { engineParts } = await import('@/lib/composition/container');
const { ResolveNode } = await import('./resolveNode');
const { ResolveEffects } = await import('./resolveEffects');
const { worktreeManager } = await import('../../../runtime/worktreeLifecycle');
const { localGit } = await import('../../../../git/local/localGit');
const { REMOTE_BRANCH_PROBE } = await import('../../../../git/local/types/index');
const { PUSH_STATE } = await import('./constants/pushState');
const { GitHostApiError } = await import('../../../ports/gitHostErrors');
const { prompts } = await import('../../../prompts/promptLibrary');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');
import type { AgentRunner } from '../../../harness/harnessExports';
import type { LocalBranchState } from '../../../../git/local/types/index';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { GitHostResolver } from '../../../ports/gitHost';
import type { ResolveAgentResponse } from './schema';
import type { ResolveEffectLedger } from './types/resolveEffects';

type NodeSupport = import('../../shared/nodeSupport').NodeSupport;
type ResolveNode = import('./resolveNode').ResolveNode;

const now = () => new Date().toISOString();

// ── fixtures ─────────────────────────────────────────────────────────────────

const REPO_URL = 'https://gitlab.example/g/p';

const ctx: FlowCtx = {
  flow: {
    id: 'flw_rn',
    taskId: 'task_rn',
    name: 'resolve node test',
    status: 'active',
    executionMode: 'cloud',
    mrIid: 7,
    mrBranch: 'feature/x',
    repoUrl: REPO_URL,
  },
  task: {
    id: 'task_rn',
    type: 'generic',
    key: 'T-RN',
    summary: 'resolve node test',
    fields: {},
    status: 'open',
    issueType: 'story',
    priority: 'P2',
    canonicalStatus: 'todo',
    canonicalIssueType: 'story',
    canonicalPriority: 'medium',
  },
  repo: { defaultBranch: 'main' },
} as unknown as FlowCtx;

/** `localPath()` decides the mode: set it (with the worktree + git spies)
 *  before a run to make the flow local-mode. */
let localPathValue: string | undefined = undefined;

const ctxHelper = {
  taskLabel: () => 'story',
  taskContext: () => 'T-RN context',
  taskPromptVars: () => ({
    'task.context': 'T-RN context',
    'task.type': 'story',
    'task.key': 'T-RN',
    'task.summary': 'resolve node test',
    'task.description': 'resolve task description',
    'task.status': 'open',
    'task.priority': 'P2',
    'task.issue_type': 'story',
    'task.canonical_status': 'todo',
    'task.canonical_priority': 'medium',
    'task.canonical_issue_type': 'story',
    'task.repo_url': 'https://git.example.com/repo.git',
  }),
  execMode: () => (localPathValue ? 'local' : 'cloud'),
  localPath: () => localPathValue,
  requireRunCwd: () => undefined,
  makeDiff: async () => ({ raw: 'diff raw', stat: '+1 -1' }),
} as unknown as FlowContextHelper;

const seedFlow = async () => {
  // idempotent seed + per-test state reset: the file runs against the shared
  // test database, so flow-owned state (comments, artifacts, runs, events,
  // the node row) is cleared and the static rows are re-inserted safely
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    'task_rn',
    'generic',
    'T-RN',
    'resolve node test',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, mr_iid, mr_branch, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
    'flw_rn',
    'task_rn',
    'resolve node test',
    'active',
    7,
    'feature/x',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    'node_rn',
    'flw_rn',
    'resolve',
    'resolve',
    'running',
    now(),
    now()
  );
  await testRun(`DELETE FROM comments WHERE flow_id='flw_rn'`);
  await testRun(`DELETE FROM events WHERE flow_id='flw_rn'`);
  await testRun(`DELETE FROM runs WHERE node_id='node_rn'`);
  await testRun(`DELETE FROM artifacts WHERE node_id='node_rn'`);
  await testRun(`UPDATE nodes SET status='running', input=NULL, output=NULL, attempt_id=NULL WHERE id='node_rn'`);
};

const seedComment = async (id: string, discussionId = `d_${id}`) =>
  await testRun(
    `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, raw, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    id,
    'flw_rn',
    7,
    discussionId,
    'reviewer',
    'Rename the badly named variable.',
    'src/a.ts',
    2,
    'open',
    null,
    now(),
    now()
  );

interface Journal {
  startAgentInputs: Record<string, unknown>[];
  labels: string[];
}

const newJournal = (): Journal => ({ startAgentInputs: [], labels: [] });

/** Runner stub mirroring the real runner's persistence contract (one run row
 *  per start, so `lastAgentId`/`followUpOn` work), answering one result per
 *  executeRun. */
const stubRunner = (support: NodeSupport, j: Journal, responses: string[]): AgentRunner =>
  ({
    startAgent: async (_c: FlowCtx, input: unknown) => {
      j.startAgentInputs.push(input as never);
      const agentId = `agent_${j.startAgentInputs.length}`;
      await support.persistRun('flw_rn', 'node_rn', agentId, `run_${j.startAgentInputs.length}`);
      return { agentId, runId: `run_${j.startAgentInputs.length}` };
    },
    executeRun: (_c: FlowCtx, _n: string, start: () => Promise<unknown>, label: string) => {
      j.labels.push(label);
      return start().then(() => ({
        result: {
          status: 'finished',
          result: responses.shift() ?? '',
          sessionId: 'session_1',
          durationMs: 1,
          usage: null,
        },
      }));
    },
  }) as unknown as AgentRunner;

const contractResponse = (): ResolveAgentResponse => ({
  summary: 'renamed the variable',
  codeChanged: true,
  decisions: [{ id: 'gl_1', action: 'fixed', reply: 'renamed badlyNamedValue', resolve: true }],
});

const make = (responses: string[], host: FakeResolveHost): { def: ResolveNode; j: Journal } => {
  const support = new NodeSupport(engineParts.transitions);
  const j = newJournal();
  // 0ms recheck: the §6A MR-head recheck is the run's only wait — injecting a
  // zero window keeps the two-read FIFO seam without a real RECHECK_MS pause.
  const def = new ResolveNode(support, stubRunner(support, j, responses), ctxHelper, hostResolver(host), 0);
  return { def, j };
};

const runInput = {
  instructions: null,
  prompt: null,
  promptIsBody: false,
  branchName: null,
  model: null,
};

// ── scripted fake host ───────────────────────────────────────────────────────

/**
 * Head-SHA reads are FIFO — the first call consumes the first value and every
 * later read repeats the last one, so "same SHA across the reads" and "the
 * head moved" both encode in one line. The raw CR `state` follows the same
 * FIFO shape (default "opened") so the F-R13/R14 MR-state gate encodes too.
 * `readError` makes every read throw (the G6 error path; captureState
 * swallows it, verifyPushState surfaces it). Reply/resolve calls are journaled.
 */
class FakeResolveHost {
  readonly shas: string[];
  readonly states: string[];
  readError: Error | null = null;
  readonly replyCalls: { threadId: string; body: string }[] = [];
  readonly resolveCalls: string[] = [];

  constructor(shas: string[], states: string[] = []) {
    this.shas = [...shas];
    this.states = [...states];
  }

  async getChangeRequest(): Promise<{ sha: string; state: string }> {
    if (this.readError) throw this.readError;
    const sha = this.shas.length > 1 ? (this.shas.shift() ?? 'sha_0') : (this.shas[0] ?? 'sha_0');
    const state = this.states.length > 1 ? (this.states.shift() ?? 'opened') : (this.states[0] ?? 'opened');
    return { sha, state };
  }

  async replyToComment(_r: string, _i: number, threadId: string, body: string) {
    this.replyCalls.push({ threadId, body });
    return { id: `gl_note_${this.replyCalls.length + 1}`, author: 'devflow-bot', createdAt: now() };
  }

  async resolveComment(_r: string, _i: number, threadId: string) {
    this.resolveCalls.push(threadId);
    return {};
  }
}

const hostResolver = (host: FakeResolveHost): GitHostResolver =>
  ({ forRepo: async () => host }) as unknown as GitHostResolver;

// ── git / worktree seam stubs ────────────────────────────────────────────────

const fullBranchState = (over: Partial<LocalBranchState>): LocalBranchState => ({
  exists: true,
  commitsAhead: 1,
  commitsBehind: 0,
  unpushedAhead: 0,
  base: 'origin/main',
  headSha: 'sha_0',
  stat: 'stat_0',
  raw: 'raw',
  pushed: true,
  ...over,
});

const stubWorktree = (): void => {
  vi.spyOn(worktreeManager, 'ensureFlowWorktree').mockResolvedValue({
    dir: '/wt/resolve',
    setupNote: null,
  });
};

/** FIFO local states; every read past the list repeats the last one (the
 *  capture → pre-run check → verify call order thus encodes in one line). */
const stubLocalStates = (...states: LocalBranchState[]): void => {
  let call = 0;
  vi.spyOn(localGit, 'localBranchState').mockImplementation(async () =>
    states.length > 1 ? states[Math.min(call++, states.length - 1)] : states[0]
  );
};

/** The F-R12 remote-branch probe passes (origin/<branch> exists) unless a
 *  test stubs the returned spy otherwise. */
const stubRemoteBranchProbe = (exists = true) =>
  vi
    .spyOn(localGit, 'probeRemoteBranch')
    .mockResolvedValue(exists ? { kind: REMOTE_BRANCH_PROBE.EXISTS } : { kind: REMOTE_BRANCH_PROBE.ABSENT });

const eventsByType = (type: string) =>
  testAll<{ type: string; message: string }>(
    `SELECT type, message FROM events WHERE flow_id='flw_rn' AND type=$1 ORDER BY created_at ASC`,
    type
  );

const nodeOutputRecord = async (): Promise<Record<string, unknown>> => {
  const raw = (await testGet<{ output: Record<string, unknown> | null }>(`SELECT output FROM nodes WHERE id='node_rn'`))
    ?.output;
  return (raw ?? {}) as Record<string, unknown>;
};

const commentStatus = async (id: string): Promise<{ status: string } | undefined> =>
  await testGet<{ status: string }>(`SELECT status FROM comments WHERE id=$1`, id);

beforeEach(async () => {
  await seedFlow();
});
afterEach(() => {
  vi.restoreAllMocks();
  localPathValue = undefined;
});

// ── §6 layer 1: the contract retry ──────────────────────────────────────────

describe('ResolveNode — the contract retry (§6 layer 1)', () => {
  it('a retryable miss gets exactly ONE feedback follow-up; a second miss fails the node', async () => {
    const host = new FakeResolveHost(['sha_before']);
    const { def, j } = make(['nothing to parse here', 'still no JSON object'], host);
    await seedComment('gl_1');

    await expect(def.run(ctx, runInput, {})).rejects.toThrow(/contained no JSON/i);

    // one main turn + exactly one bounded feedback turn
    expect(j.startAgentInputs).toHaveLength(2);
    expect(j.labels).toEqual(['resolve', 'resolve contract retry']);
    // the feedback re-runs on the SAME agent session
    expect(j.startAgentInputs[1]?.followUpOn).toBe('agent_1');
    // the trail names the retry via the pipeline's typed `output_retry`
    // event (step 05); nothing on the host was touched
    expect((await eventsByType('output_retry')).some(e => e.message.includes('Retrying with feedback'))).toBe(true);
    expect(host.resolveCalls).toEqual([]);
  });
});

// ── the full task vocabulary at both call sites ─────────────────────────────

describe('ResolveNode — the full task vocabulary (run and preview)', () => {
  const answered = () =>
    JSON.stringify({
      summary: 'answered the question',
      codeChanged: false,
      decisions: [{ id: 'gl_1', action: 'answered', reply: 'two clients, one per surface', resolve: false }],
    });

  it('the run call site provides every task var', async () => {
    const host = new FakeResolveHost(['sha_before']);
    const { def } = make([answered()], host);
    await seedComment('gl_1');
    const spy = vi.spyOn(prompts, 'assemblePrompt');

    await def.run(ctx, runInput, {});

    const vars = spy.mock.calls[0]?.[1];
    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(vars?.[name], name).toBeTypeOf('string');
      expect(vars?.[name], name).not.toBe('');
    }
  });

  it('the preview call site provides every task var', async () => {
    const host = new FakeResolveHost(['sha_before']);
    const { def } = make([], host);
    // a pre-MR flow keeps the configured branch — no MR target resolution
    const previewCtx = { ...ctx, flow: { ...ctx.flow, mrIid: undefined } } as unknown as FlowCtx;
    const spy = vi.spyOn(prompts, 'assemblePrompt');

    const preview = await def.previewPrompt(previewCtx, null, {});
    expect(preview).not.toBeNull();

    const vars = spy.mock.calls[0]?.[1];
    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(vars?.[name], name).toBeTypeOf('string');
      expect(vars?.[name], name).not.toBe('');
    }
  });
});

// ── §6 layer 3: push-state verification (§6A / G6) ──────────────────────────

describe('ResolveNode — verifyPushState', () => {
  it('an unreadable MR head yields unknown: threads stay open and the error is loud (G6)', async () => {
    const host = new FakeResolveHost(['sha_before']);
    host.readError = new Error('401 unverified');
    const { def } = make(
      [
        JSON.stringify({
          summary: 'answered the question',
          codeChanged: false,
          decisions: [{ id: 'gl_1', action: 'answered', reply: 'two clients, one per surface', resolve: false }],
        }),
      ],
      host
    );
    await seedComment('gl_1');

    await def.run(ctx, runInput, {});

    // unknown ⇒ no resolution authority: the answer posts, the thread stays open
    expect(host.resolveCalls).toEqual([]);
    expect(await commentStatus('gl_1')).toEqual({ status: 'open' });
    expect((await eventsByType('error')).some(e => e.message.includes('could not verify the MR head'))).toBe(true);
    expect(await nodeOutputRecord()).toMatchObject({ pushed: false, resolved: 0, codeChanged: false, hostFailures: 0 });
  });
});

// ── §6A: cloud mode verifies on MR-head movement alone ──────────────────────

describe('ResolveNode — cloud mode (§6A)', () => {
  it('pushes nothing locally: `pushed` comes from MR-head movement only', { timeout: 20_000 }, async () => {
    const host = new FakeResolveHost(['sha_before', 'sha_after']);
    const pushSpy = vi.spyOn(localGit, 'pushBranch');
    const { def, j } = make([JSON.stringify(contractResponse())], host);
    await seedComment('gl_1');

    await def.run(ctx, runInput, {});

    // no local path exists in cloud mode — the cloud agent owns pushing
    expect(pushSpy).not.toHaveBeenCalled();
    expect(j.labels).toEqual(['resolve']); // no hook-fix turn either
    expect(host.resolveCalls).toEqual(['d_gl_1']);
    expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 1, codeChanged: true, pushed: true });
  });
});

// ── F-R13/R14: the MR-state gate ─────────────────────────────────────────────

describe('ResolveNode — the MR-state gate (F-R13/R14)', () => {
  it('F-R13: an MR merged before the run finishes done with zero counts and NO agent turn', async () => {
    const host = new FakeResolveHost(['sha_0'], ['merged']);
    const { def, j } = make([JSON.stringify(contractResponse())], host);
    await seedComment('gl_1');

    await def.run(ctx, runInput, {});

    // no agent run, no repair turn, no host effects — nothing to resolve
    expect(j.startAgentInputs).toEqual([]);
    expect(j.labels).toEqual([]);
    expect(host.replyCalls).toEqual([]);
    expect(host.resolveCalls).toEqual([]);
    expect(await nodeOutputRecord()).toMatchObject({ resolved: 0, replied: 0, wontfix: 0, skipped: 0, pushed: false });
    expect(
      (await eventsByType('lifecycle')).some(e => e.message.includes('MR merged/closed. Nothing to resolve'))
    ).toBe(true);
    expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
      status: 'done',
    });
  });

  it('F-R13: an MR closed before the run skips the agent the same way', async () => {
    const host = new FakeResolveHost(['sha_0'], ['closed']);
    const { def, j } = make([JSON.stringify(contractResponse())], host);
    await seedComment('gl_1');

    await def.run(ctx, runInput, {});

    expect(j.startAgentInputs).toEqual([]);
    expect(
      (await eventsByType('lifecycle')).some(e => e.message.includes('MR merged/closed. Nothing to resolve'))
    ).toBe(true);
  });

  it(
    'F-R14: an MR merged mid-run posts replies, skips the closes, and carries the counts + event',
    { timeout: 20_000 },
    async () => {
      // the capture read sees the OPEN state; the verify read sees merged (head moved)
      const host = new FakeResolveHost(['sha_before', 'sha_after'], ['opened', 'merged']);
      const { def } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // the reply posted; the threaded close never ran; the closure counts as skipped
      expect(host.replyCalls).toHaveLength(1);
      expect(host.resolveCalls).toEqual([]);
      expect(await commentStatus('gl_1')).toEqual({ status: 'open' });
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 0, replied: 1, skipped: 1 });
      expect(
        (await eventsByType('lifecycle')).some(e => e.message.includes('MR merged/closed mid-run; closes skipped'))
      ).toBe(true);
      // ONE planner warning explains the degrade — not a per-thread sermon
      expect(
        (await eventsByType('log')).filter(e => e.message.includes('hread closes are skipped; replies still post'))
      ).toHaveLength(1);
    }
  );
});

// ── F-R11: concurrent-push attribution (local mode) ─────────────────────────

describe('ResolveNode — concurrent-push attribution (F-R11)', () => {
  const fixedNoReply = JSON.stringify({
    summary: 'renamed the variable',
    codeChanged: true,
    decisions: [{ id: 'gl_1', action: 'fixed', resolve: true }],
  });

  it(
    "head moved + this run's flush pushed ⇒ pushed (the flush is the verified pusher)",
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      // capture sees a synced branch; the pre-run check sees stranded commits
      // (the flush pushes them); the verify read sees the moved MR head
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 2 })
      );
      const pushSpy = vi.spyOn(localGit, 'pushBranch').mockResolvedValue('origin');
      const containSpy = vi.spyOn(localGit, 'localHeadInRemoteBranch');
      const host = new FakeResolveHost(['sha_before', 'sha_after'], ['opened']);
      const { def } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // the flush is the credited pusher — no containment probe needed
      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(containSpy).not.toHaveBeenCalled();
      expect(host.resolveCalls).toEqual(['d_gl_1']);
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 1, pushed: true, codeChanged: true });
    }
  );

  it(
    'head moved + no own push + the local head IS contained in fetched origin/<branch> ⇒ pushed',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      // capture + the pre-run check see a synced branch (no flush this cycle)
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 })
      );
      const pushSpy = vi.spyOn(localGit, 'pushBranch');
      const containSpy = vi.spyOn(localGit, 'localHeadInRemoteBranch').mockResolvedValue(true);
      const host = new FakeResolveHost(['sha_before', 'sha_after'], ['opened']);
      const { def } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // the movement is verified ours via containment — the fix closes its thread
      expect(containSpy).toHaveBeenCalledTimes(1);
      expect(pushSpy).not.toHaveBeenCalled();
      expect(host.resolveCalls).toEqual(['d_gl_1']);
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 1, pushed: true, codeChanged: true });
    }
  );

  it(
    'head moved + no own push + NOT contained ⇒ none, threads stay open, the explicit event',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 })
      );
      const pushSpy = vi.spyOn(localGit, 'pushBranch');
      const containSpy = vi.spyOn(localGit, 'localHeadInRemoteBranch').mockResolvedValue(false);
      const host = new FakeResolveHost(['sha_before', 'sha_after'], ['opened']);
      const { def } = make([fixedNoReply], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // a teammate's concurrent push is never credited as this run's fix:
      // the thread stays open, nothing was pushed by the engine
      expect(containSpy).toHaveBeenCalledTimes(1);
      expect(pushSpy).not.toHaveBeenCalled();
      expect(host.resolveCalls).toEqual([]);
      expect(await commentStatus('gl_1')).toEqual({ status: 'open' });
      expect(await nodeOutputRecord()).toMatchObject({
        resolved: 0,
        replied: 0,
        pushed: false,
        codeChanged: false,
        skipped: 1,
      });
      expect(
        (await eventsByType('error')).some(e =>
          e.message.includes(
            "the MR head moved during the run but the movement is not this run's commits. A concurrent push on the branch; threads stay open"
          )
        )
      ).toBe(true);
    }
  );

  it(
    '(documented limitation) cloud stays movement-only — a moved head is pushed with no containment probe',
    { timeout: 20_000 },
    async () => {
      const containSpy = vi.spyOn(localGit, 'localHeadInRemoteBranch');
      const host = new FakeResolveHost(['sha_before', 'sha_after'], ['opened']);
      const { def } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // cloud mode has no local checkout to verify against — head movement wins
      expect(containSpy).not.toHaveBeenCalled();
      expect(await nodeOutputRecord()).toMatchObject({ pushed: true, resolved: 1 });
    }
  );
});

// ── §6A: the engine push in local mode ──────────────────────────────────────

describe('ResolveNode — the engine push (§6A)', () => {
  it(
    'local_only commits are pushed in finalize; threads close once the fix is on the MR',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      // capture + the pre-run check see a synced branch; the post-run verify
      // sees the agent's new local commits the remote branch lacks
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_b', unpushedAhead: 2 })
      );
      const pushSpy = vi.spyOn(localGit, 'pushBranch').mockResolvedValue('origin');
      const host = new FakeResolveHost(['sha_before']);
      const { def } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // exactly one engine push — the finalize one (no pre-run backlog this cycle)
      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(host.resolveCalls).toEqual(['d_gl_1']);
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 1, codeChanged: true, pushed: true });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'done',
      });
    }
  );

  it(
    'F-R8: a hook rejection gets ONE fix turn; a surviving rejection publishes a work-preserving FAILED outcome, never a throw',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_b', unpushedAhead: 1 })
      );
      const rejections = [
        new Error('! [remote rejected] feature/x -> feature/x (pre-receive hook declined)'),
        new Error('! [remote rejected] feature/x -> feature/x (pre-receive hook declined)'),
      ];
      const pushSpy = vi.spyOn(localGit, 'pushBranch').mockImplementation(async () => {
        const error = rejections.shift();
        if (error) throw error;
        return 'origin';
      });
      const host = new FakeResolveHost(['sha_before']);
      const { def, j } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      // no throw — the run's work survives its own failure
      await def.run(ctx, runInput, {});

      // exactly one bounded fix turn carrying the hook output, then the re-push
      expect(j.startAgentInputs).toHaveLength(2);
      const fixPrompt = String(j.startAgentInputs[1]?.prompt);
      expect(fixPrompt).toContain('rejected by a repository hook');
      expect(fixPrompt).toContain('pre-receive hook declined');
      expect(pushSpy).toHaveBeenCalledTimes(2);
      // the agent's work is real: the reply posted and the output carried the run
      expect(host.replyCalls).toHaveLength(1);
      expect(host.resolveCalls).toEqual([]); // pushState stays local_only — no resolve authority
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 0, replied: 1, pushed: false, hostFailures: 0 });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'failed',
      });
      // today's loud hook copy rides the lifecycle event — not a generic error
      expect(
        (await eventsByType('lifecycle')).some(e =>
          e.message.includes("the repo's hooks rejected branch feature/x again after the fix turn")
        )
      ).toBe(true);
    }
  );

  it(
    'F-R5: a non-fast-forward push gets ONE rebase turn (fetch/rebase wording, no hook wording), then one re-push lands',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_b', unpushedAhead: 2 })
      );
      const nonFf = new Error(
        [
          'To https://gitlab.example/g/p.git',
          ' ! [rejected]        feature/x -> feature/x (fetch first)',
          "error: failed to push some refs to 'https://gitlab.example/g/p.git'",
          'hint: Updates were rejected because the tip of your current branch is behind its remote counterpart',
        ].join('\n')
      );
      // the first push fails non-FF, the re-push succeeds
      const pushSpy = vi.spyOn(localGit, 'pushBranch').mockResolvedValue('origin');
      pushSpy.mockImplementationOnce(async () => {
        throw nonFf;
      });
      const host = new FakeResolveHost(['sha_before']);
      const { def, j } = make([JSON.stringify(contractResponse()), '{"summary": "rebased onto origin"}'], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // exactly ONE rebase turn — the misrouted hook instruction never runs
      expect(j.startAgentInputs).toHaveLength(2);
      expect(j.labels).toEqual(['resolve', 'resolve rebase fix']);
      const rebasePrompt = String(j.startAgentInputs[1]?.prompt);
      expect(rebasePrompt).toContain('git fetch origin');
      expect(rebasePrompt).toContain('rebase this branch onto `origin/feature/x`');
      expect(rebasePrompt).not.toMatch(/hook/i);
      expect(pushSpy).toHaveBeenCalledTimes(2);
      // the re-push landed: threads close, the node finishes done
      expect(host.resolveCalls).toEqual(['d_gl_1']);
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 1, pushed: true });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'done',
      });
    }
  );

  it(
    'F-R6: the rebase lands but the re-push still fails — a FAILED outcome carrying the output, replies intact',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_b', unpushedAhead: 2 })
      );
      const nonFf = () =>
        new Error('error: failed to push some refs. Hint: the remote moved ahead (non-fast-forward)');
      vi.spyOn(localGit, 'pushBranch').mockImplementation(async () => {
        throw nonFf();
      });
      const host = new FakeResolveHost(['sha_before']);
      const { def, j } = make([JSON.stringify(contractResponse()), '{"summary": "rebased onto origin"}'], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {}); // no throw

      // exactly 2 agent turns: the main run + the one bounded rebase turn
      expect(j.startAgentInputs).toHaveLength(2);
      expect(j.labels).toEqual(['resolve', 'resolve rebase fix']);
      // the work is preserved: the reply posted, no resolve authority (local_only)
      expect(host.replyCalls).toHaveLength(1);
      expect(host.resolveCalls).toEqual([]);
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 0, replied: 1, pushed: false });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'failed',
      });
      // the F-R6 copy names the manual rebase fix
      expect(
        (await eventsByType('lifecycle')).some(e =>
          e.message.includes('remote moved ahead and the rebase did not land. Rebase feature/x manually and retry')
        )
      ).toBe(true);
    }
  );

  it(
    'F-R7: a denied push never spends a repair turn — done outcome, replies post, the event names the permission',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_b', unpushedAhead: 2 })
      );
      // real GitLab shape: the denial rides a pre-receive-declined wrapper line
      const pushSpy = vi
        .spyOn(localGit, 'pushBranch')
        .mockRejectedValue(
          new Error(
            [
              'remote: GitLab: You are not allowed to push code to this project',
              ' ! [remote rejected] feature/x -> feature/x (pre-receive hook declined)',
              "error: failed to push some refs to 'https://gitlab.example/g/p.git'",
            ].join('\n')
          )
        );
      const host = new FakeResolveHost(['sha_before']);
      const { def, j } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // ZERO repair turns, ONE push attempt — denied is never retried by an agent
      expect(j.startAgentInputs).toHaveLength(1);
      expect(j.labels).toEqual(['resolve']);
      expect(pushSpy).toHaveBeenCalledTimes(1);
      // the reply-only responder stance: replies post, threads stay open, run degrades done
      expect(host.replyCalls).toHaveLength(1);
      expect(host.resolveCalls).toEqual([]);
      expect(await commentStatus('gl_1')).toEqual({ status: 'open' });
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 0, replied: 1, pushed: false, hostFailures: 0 });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'done',
      });
      // the explicit event names the permission
      expect(
        (await eventsByType('error')).some(e => e.message.includes('push of branch feature/x denied by the git host'))
      ).toBe(true);
    }
  );

  it(
    'F-R10: a failed pre-run flush never blocks the run — no repair turn spent, the agent still fires',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      // capture sees a synced branch; the pre-run check sees stranded commits
      // (their push fails non-FF); the post-run verify sees the branch synced
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 2 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 })
      );
      const nonFf = new Error('error: failed to push some refs. Non-fast-forward, fetch first');
      const pushSpy = vi.spyOn(localGit, 'pushBranch').mockRejectedValue(nonFf);
      const host = new FakeResolveHost(['sha_before']);
      const { def, j } = make(
        [
          JSON.stringify({
            summary: 'answered the question',
            codeChanged: false,
            decisions: [{ id: 'gl_1', action: 'answered', reply: 'because X', resolve: false }],
          }),
        ],
        host
      );
      await seedComment('gl_1');

      await def.run(ctx, runInput, {}); // no throw

      // the flush pushed (and failed) once, spent NO repair turn; the run still
      // reached its own agent and finished
      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(j.startAgentInputs).toHaveLength(1);
      expect(j.labels).toEqual(['resolve']);
      expect(host.replyCalls).toHaveLength(1);
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'done',
      });
      // the classified emit names the situation without failing the node
      expect(
        (await eventsByType('log')).some(e =>
          e.message.includes('push of branch feature/x rejected: the remote moved ahead')
        )
      ).toBe(true);
    }
  );

  it(
    'F-R18: a 401 reply fails the outcome with the token/scope copy; the remaining effects still apply',
    { timeout: 20_000 },
    async () => {
      const resolveCalls: string[] = [];
      const authHost = {
        getChangeRequest: async () => ({ sha: 'sha_before' }),
        replyToComment: async () => {
          throw new GitHostApiError('invalid token', '/notes', 401);
        },
        resolveComment: async (_r: string, _i: number, threadId: string) => {
          resolveCalls.push(threadId);
          return {};
        },
      };
      const { def } = make([JSON.stringify(contractResponse())], authHost as unknown as FakeResolveHost);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // remaining effects continue past the auth failure: the threaded resolve ran
      expect(resolveCalls).toEqual(['d_gl_1']);
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 0, hostFailures: 1, pushed: false });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'failed',
      });
      // the event carries the explicit token/scope copy
      expect(
        (await eventsByType('lifecycle')).some(e =>
          e.message.includes(
            'host authentication failed (401/403). Check the git host token and its scope; effects could not be applied'
          )
        )
      ).toBe(true);
    }
  );

  it(
    'an infra push failure degrades, not fails: replies post, threads stay open, pushed=false',
    { timeout: 20_000 },
    async () => {
      localPathValue = '/repo/checkout';
      stubWorktree();
      stubRemoteBranchProbe();
      stubLocalStates(
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_a', unpushedAhead: 0 }),
        fullBranchState({ stat: 'stat_b', unpushedAhead: 2 })
      );
      vi.spyOn(localGit, 'pushBranch').mockRejectedValue(
        new Error('ssh: connect to host gitlab.example port 22: No route to host')
      );
      const host = new FakeResolveHost(['sha_before']);
      const { def } = make([JSON.stringify(contractResponse())], host);
      await seedComment('gl_1');

      await def.run(ctx, runInput, {});

      // the agent's work is real: the run completes, the reply posts…
      expect(host.replyCalls).toHaveLength(1);
      expect(host.resolveCalls).toEqual([]); // …but a local-only fix never closes
      expect(await commentStatus('gl_1')).toEqual({ status: 'open' });
      expect(await nodeOutputRecord()).toMatchObject({ resolved: 0, replied: 1, pushed: false, hostFailures: 0 });
      expect(await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id='node_rn'`)).toEqual({
        status: 'done',
      });
      // …and the failure names the push, not the node
      expect((await eventsByType('error')).some(e => e.message.includes('push of branch feature/x failed'))).toBe(true);
    }
  );
});

// ── §6 layer 4: restart recovery ────────────────────────────────────────────

describe('ResolveNode — recover()', () => {
  const emptyLedger: ResolveEffectLedger = { replies: [], resolvedDiscussions: [] };
  const finishedResult = (text: string): AgentRunResult => ({
    status: 'finished',
    result: text,
    sessionId: 'session_crash',
    durationMs: 1,
    usage: null,
  });

  it('re-applies the recorded result and completes the remaining ledgered effects', async () => {
    await seedComment('gl_1');
    const support = new NodeSupport(engineParts.transitions);
    const response = contractResponse();

    // the pre-crash host answers the reply, then dies on the threaded resolve
    let preCrashResolveFails = 1;
    const crashedHost = {
      replyToComment: async () => ({ id: 'gl_note_1', author: 'devflow-bot', createdAt: now() }),
      resolveComment: async () => {
        if (preCrashResolveFails > 0) {
          preCrashResolveFails -= 1;
          throw new Error('host down mid-finalize');
        }
        return {};
      },
    };

    // simulate the interrupted run at the effects layer: the reply landed and
    // is journaled into the artifact's persistProgress (with the pre-crash
    // verify), then the process died before the threaded resolve landed
    await new ResolveEffects(support, { forRepo: async () => crashedHost } as unknown as GitHostResolver).apply({
      flowId: 'flw_rn',
      nodeId: 'node_rn',
      repoUrl: REPO_URL,
      executionMode: null,
      mrIid: 7,
      response,
      open: await support.openComments('flw_rn', 7),
      pushState: PUSH_STATE.PUSHED,
      mrClosed: false,
      ledger: emptyLedger,
      persistProgress: async (ledger: ResolveEffectLedger) => {
        await support.saveArtifact('node_rn', 'flw_rn', 'resolve', 'summary', {
          ledger,
          pushState: PUSH_STATE.PUSHED,
          codeChanged: true,
        });
      },
    });
    expect(await commentStatus('gl_1')).toEqual({ status: 'open' });

    // the host recovers with the restart: the recovery side closes the thread
    const recoveredHost = new FakeResolveHost(['sha_before']);
    const def = new ResolveNode(
      support,
      {
        startAgent: async () => ({ agentId: 'agent_1', runId: 'run_1' }),
        executeRun: async () => ({ result: finishedResult('') }),
      } as unknown as AgentRunner,
      ctxHelper,
      hostResolver(recoveredHost)
    );

    const ok = await def.recover(
      ctx,
      await support.nodeByKey('flw_rn', 'resolve'),
      finishedResult(JSON.stringify(response)),
      'server restarted mid-finalize'
    );

    expect(ok).toEqual({ kind: 'recovered' });
    expect(await commentStatus('gl_1')).toEqual({ status: 'resolved' });
    expect(recoveredHost.resolveCalls).toEqual(['d_gl_1']);
    // the ledgered reply is NOT posted again (replied stays 0)
    expect(await nodeOutputRecord()).toMatchObject({ resolved: 1, replied: 0, pushed: true });
    expect(
      (await eventsByType('lifecycle')).some(e => e.message.includes('recovered: server restarted mid-finalize'))
    ).toBe(true);
  });

  it('a recorded reply envelope replays the hold — the node rests at waiting with the question in chat (R5)', async () => {
    const QUESTION = 'which of the open comments should I resolve?';
    const support = new NodeSupport(engineParts.transitions);
    const { def } = make([], new FakeResolveHost(['sha_before']));

    const ok = await def.recover(
      ctx,
      (await support.nodeByKey('flw_rn', 'resolve')),
      finishedResult(JSON.stringify({ reply: { message: QUESTION } })),
      'server restarted'
    );

    expect(ok).toEqual({ kind: 'recovered' });
    const row = await testGet<{ status: string; output: unknown }>(
      `SELECT status, output FROM nodes WHERE id='node_rn'`
    );
    if (!row) throw new Error('node row node_rn');
    expect(row.status).toBe('waiting');
    expect(row.output).toBeNull();
    const artifact = await testGet<{ kind: string; content: string }>(
      `SELECT kind, content FROM artifacts WHERE node_id='node_rn' ORDER BY version DESC LIMIT 1`
    );
    expect(artifact?.kind).toBe('input_request');
    expect(JSON.parse(artifact?.content ?? '')).toEqual({ message: QUESTION });
    expect(
      await testGet<{ role: string; thread: string | null; content: string }>(
        `SELECT role, thread, content FROM messages WHERE flow_id='flw_rn'`
      )
    ).toEqual({ role: 'assistant', thread: null, content: QUESTION });
    expect(
      (await eventsByType('lifecycle')).some(e => e.message === 'Resolve asked the developer (recovered: server restarted)')
    ).toBe(true);
  });
});
