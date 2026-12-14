/**
 * BranchPusher — the §6A engine push + repair turns (the design doc's "engine
 * push + repair turns" concern): the push-failure taxonomy driving the repair
 * decision (denied → zero repair turns, rebase/hook → one bounded fix turn,
 * infra → degrade; repair: false never spends a turn), the terminal re-push
 * copies (F-R6/R8), and "never throws". Stubbed NodeSupport/AgentRunner seams
 * + spied `localGit.pushBranch` — no database (AGENTS.md §1).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { localGit } from '../../../../git/local/localGit';
import { REMOTE_BRANCH_PROBE } from '../../../../git/local/types/index';
import { EVENT_KIND } from '../../../constants/vocabulary';
import { BranchPusher } from './branchPusher';
import type { BranchPushParams } from './types/branchPush';
import { PUSH_FAILURE_CLASSES } from '../mergeRequest/utils/classifyPushFailure';
import { remoteBranchGoneNote } from './utils/finishNotes';

import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { NodeSupport } from '../../shared/nodeSupport';

type Emitted = { kind: string; message: string };

const makePusher = (): {
  pusher: BranchPusher;
  emitted: Emitted[];
  repairs: { prompts: string[]; labels: string[] };
  /** the F-R12 remote-branch probe (passes by default; a test re-stubs it) */
  probe: ReturnType<typeof vi.spyOn>;
} => {
  const emitted: Emitted[] = [];
  const support = {
    emit: async (_f: string, _n: string, kind: string, message: string) => {
      emitted.push({ kind, message });
    },
    lastAgentId: async () => 'agent_1',
  } as unknown as NodeSupport;
  const repairs: { prompts: string[]; labels: string[] } = { prompts: [], labels: [] };
  const runner = {
    startAgent: async (_c: FlowCtx, input: { prompt: string }) => {
      repairs.prompts.push(input.prompt);
      return { agentId: 'agent_2', runId: 'run_2' };
    },
    executeRun: (_c: FlowCtx, _n: string, start: () => Promise<unknown>, label: string) => {
      repairs.labels.push(label);
      return start().then(() => ({
        result: { status: 'finished', result: '', sessionId: 's', durationMs: 1, usage: null },
      }));
    },
  } as unknown as AgentRunner;
  const ctxHelper = { localPath: () => '/repo/checkout' } as unknown as FlowContextHelper;
  const probe = vi.spyOn(localGit, 'probeRemoteBranch').mockResolvedValue({ kind: REMOTE_BRANCH_PROBE.EXISTS });
  return { pusher: new BranchPusher(support, runner, ctxHelper), emitted, repairs, probe };
};

const ctx = { flow: { id: 'flw_bp', executionMode: 'local' }, task: { key: 'T-BP' } } as unknown as FlowCtx;

const params = (over: Partial<BranchPushParams> = {}): BranchPushParams => ({
  nodeId: 'node_bp',
  repoUrl: 'https://gitlab.example/g/p.git',
  mrBranch: 'feature/x',
  worktree: '/wt/resolve',
  model: null,
  settingSources: [],
  label: 'resolve',
  repair: true,
  ...over,
});

const NON_FF =
  "error: failed to push some refs to 'https://gitlab.example/g/p.git'. Hint: tip of your current branch is behind (non-fast-forward)";
const HOOK = '! [remote rejected] feature/x -> feature/x (pre-receive hook declined)';
const DENIED = [
  'remote: GitLab: You are not allowed to push code to this project',
  ' ! [remote rejected] feature/x -> feature/x (pre-receive hook declined)',
  "error: failed to push some refs to 'https://gitlab.example/g/p.git'",
].join('\n');

describe('BranchPusher.pushLocalBranch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rebase rejection with repair: ONE rebase turn (fetch/rebase wording, no hook wording), then the re-push lands', async () => {
    const { pusher, emitted, repairs } = makePusher();
    vi.spyOn(localGit, 'pushBranch').mockRejectedValueOnce(new Error(NON_FF)).mockResolvedValueOnce('origin');

    const result = await pusher.pushLocalBranch(ctx, params());

    expect(result).toEqual({ pushed: true, reason: null, terminalReason: null });
    expect(repairs.labels).toEqual(['resolve rebase fix']); // exactly ONE turn
    expect(repairs.prompts[0]).toContain('git fetch origin');
    expect(repairs.prompts[0]).toContain('rebase this branch onto `origin/feature/x`');
    expect(repairs.prompts[0]).not.toMatch(/hook/i);
    expect(emitted.some(e => e.kind === EVENT_KIND.LOG && e.message.includes('pushed after the fix turn'))).toBe(true);
  });

  it('hook rejection surviving its fix turn returns the loud terminal copy — never throws (F-R8)', async () => {
    const { pusher, repairs } = makePusher();
    vi.spyOn(localGit, 'pushBranch').mockRejectedValue(new Error(HOOK));

    const result = await pusher.pushLocalBranch(ctx, params());

    expect(result.pushed).toBe(false);
    expect(result.terminalReason).toBe(
      "the repo's hooks rejected branch feature/x again after the fix turn. Fix the code and retry the node: ! [remote rejected] feature/x -> feature/x (pre-receive hook declined)"
    );
    expect(repairs.labels).toEqual(['resolve hook fix']); // the fix turn ran…
    expect(repairs.prompts[0]).toContain('rejected by a repository hook'); // …with the hook prompt
  });

  it('rebase rejection surviving its fix turn returns the F-R6 terminal copy', async () => {
    const { pusher } = makePusher();
    vi.spyOn(localGit, 'pushBranch').mockRejectedValue(new Error(NON_FF));

    const result = await pusher.pushLocalBranch(ctx, params());

    expect(result.pushed).toBe(false);
    expect(result.terminalReason).toBe(
      'remote moved ahead and the rebase did not land. Rebase feature/x manually and retry'
    );
  });

  it('denied push spends ZERO repair turns and emits the permission event (F-R7)', async () => {
    const { pusher, emitted, repairs } = makePusher();
    const pushSpy = vi.spyOn(localGit, 'pushBranch').mockRejectedValue(new Error(DENIED));

    const result = await pusher.pushLocalBranch(ctx, params());

    expect(result).toEqual({
      pushed: false,
      reason:
        "push of branch feature/x denied by the git host. The flow's credentials may not push to this branch; replies will post, threads stay open",
      terminalReason: null,
    });
    expect(pushSpy).toHaveBeenCalledTimes(1); // one attempt, no re-push
    expect(repairs.labels).toEqual([]); // no repair turn even with repair: true
    expect(emitted.some(e => e.kind === EVENT_KIND.ERROR && e.message.includes('denied by the git host'))).toBe(true);
  });

  it('infra failure degrades with the network copy — no repair turn (F-R9)', async () => {
    const { pusher, emitted, repairs } = makePusher();
    vi.spyOn(localGit, 'pushBranch').mockRejectedValue(
      new Error('ssh: connect to host gitlab.example port 22: No route to host')
    );

    const result = await pusher.pushLocalBranch(ctx, params());

    expect(result.pushed).toBe(false);
    expect(result.terminalReason).toBeNull();
    expect(result.reason).toContain(
      'push of branch feature/x failed: ssh: connect to host gitlab.example port 22: No route to host'
    );
    expect(repairs.labels).toEqual([]);
    expect(
      emitted.some(e => e.kind === EVENT_KIND.ERROR && e.message.includes('push of branch feature/x failed'))
    ).toBe(true);
  });

  it('repair: false classifies and emits but never spends a repair turn (F-R10, the pre-run flush)', async () => {
    const { pusher, emitted, repairs } = makePusher();
    const pushSpy = vi.spyOn(localGit, 'pushBranch').mockRejectedValue(new Error(NON_FF));

    const result = await pusher.pushLocalBranch(ctx, params({ repair: false }));

    expect(result.pushed).toBe(false);
    expect(result.terminalReason).toBeNull();
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(repairs.labels).toEqual([]);
    expect(
      emitted.some(
        e =>
          e.kind === EVENT_KIND.LOG &&
          e.message.includes('the remote moved ahead. A rebase is needed; the run continues')
      )
    ).toBe(true);
  });

  it('classifies via the shared vocabulary object (denied → rebase → hook order pin)', async () => {
    // the same text contains a HOOK_PATTERNS signature (`failed to push some refs`)
    // and a REBASE signature — the ordering decides, not the hook group
    expect(PUSH_FAILURE_CLASSES.REBASE).toBe('rebase');
    const { pusher } = makePusher();
    const pushSpy = vi
      .spyOn(localGit, 'pushBranch')
      .mockRejectedValueOnce(new Error(NON_FF))
      .mockResolvedValueOnce('origin');
    const result = await pusher.pushLocalBranch(ctx, params());
    // the rebase repair ran (not the hook one) — the misclassification pin at the service level
    expect(result.pushed).toBe(true);
    expect(pushSpy).toHaveBeenCalledTimes(2);
  });

  it('F-R12: a deleted remote branch skips the push entirely — the ref is never re-created', async () => {
    const { pusher, emitted, probe } = makePusher();
    probe.mockResolvedValue({ kind: REMOTE_BRANCH_PROBE.ABSENT });
    const pushSpy = vi.spyOn(localGit, 'pushBranch');

    const result = await pusher.pushLocalBranch(ctx, params());

    // NO push call — a plain push would silently re-create the deleted ref
    expect(pushSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      pushed: false,
      reason: remoteBranchGoneNote('feature/x'),
      terminalReason: null,
    });
    expect(
      emitted.some(
        e =>
          e.kind === EVENT_KIND.LOG &&
          e.message.includes(
            'the remote branch feature/x is gone from origin. The push is skipped so a ref the MR no longer tracks is not re-created; threads stay open'
          )
      )
    ).toBe(true);
  });

  it('F-R12: the probe also guards the post-repair re-push — the deleted remote becomes a degrade, not a terminal', async () => {
    const { pusher, repairs, probe } = makePusher();
    // the first push is allowed (hook rejects it); the re-push probe finds the branch gone
    probe
      .mockResolvedValueOnce({ kind: REMOTE_BRANCH_PROBE.EXISTS })
      .mockResolvedValueOnce({ kind: REMOTE_BRANCH_PROBE.ABSENT });
    vi.spyOn(localGit, 'pushBranch').mockRejectedValue(new Error(HOOK));

    const result = await pusher.pushLocalBranch(ctx, params());

    // the fix turn ran, then the re-push was skipped — a degrade (replies post),
    // never the F-R8 exhausted-repair terminal
    expect(repairs.labels).toEqual(['resolve hook fix']);
    expect(result.pushed).toBe(false);
    expect(result.terminalReason).toBeNull();
    expect(result.reason).toContain('is gone from origin');
  });

  it('T18: a failed probe fetch is infra, never "the remote branch is gone" — push skipped this cycle, no repair turn', async () => {
    const { pusher, emitted, repairs, probe } = makePusher();
    probe.mockResolvedValue({
      kind: REMOTE_BRANCH_PROBE.FETCH_FAILED,
      detail: 'ssh: connect to host gitlab.example port 22: No route to host',
    });
    const pushSpy = vi.spyOn(localGit, 'pushBranch');

    const result = await pusher.pushLocalBranch(ctx, params());

    expect(pushSpy).not.toHaveBeenCalled();
    expect(result.pushed).toBe(false);
    expect(result.terminalReason).toBeNull();
    expect(result.reason).toContain('could not verify remote branch feature/x (fetch failed:');
    expect(result.reason).toContain('No route to host');
    expect(result.reason).not.toContain('is gone from origin');
    expect(repairs.labels).toEqual([]);
    expect(
      emitted.some(e => e.kind === EVENT_KIND.ERROR && e.message.includes('could not verify remote branch'))
    ).toBe(true);
    // and the gone-report is absent from every event
    expect(emitted.some(e => e.message.includes('is gone from origin'))).toBe(false);
  });
});
