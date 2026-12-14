import { afterEach, describe, expect, it, vi } from 'vitest';

const streamRun = vi.fn();
const cancelRun = vi.fn();
const hostCreateRun = vi.fn();

vi.mock('./host/localAgentHost', () => ({
  // the pinned localAgentHost instance is built from this mock — the service's
  // run lifecycle calls land on these spies. A constructor that returns an
  // object (regular function, not an arrow) so `new LocalAgentHost()` works.
  LocalAgentHost: vi.fn(function mockLocalAgentHost() {
    return {
      createRun: (...args: unknown[]) => hostCreateRun(...args),
      streamRun: (...args: unknown[]) => streamRun(...args),
      cancelRun: (...args: unknown[]) => cancelRun(...args),
      hasActiveRun: () => false,
      releaseRun: vi.fn(),
    };
  }),
}));

vi.mock('../../db', () => ({
  db: {
    getSetting: (key: string, fallback: unknown) => (key === 'local_agent.timeout_ms' ? 30 : fallback),
  },
}));

const gitRun = vi.fn();

vi.mock('../../git/commandExecutor/gitCommandExecutor', () => ({
  gitCommandExecutor: { run: (...args: unknown[]) => gitRun(...args) },
}));

vi.mock('../../git/commandExecutor/constants/index', () => ({
  GIT_FETCH_TIMEOUT_MS: 300_000,
}));

vi.mock('../../git/branchNameValidator', () => ({
  BranchNameValidator: { assertValid: async () => {} },
}));

vi.mock('../cursorSdk', () => ({
  cursorAgent: {
    available: async () => true,
    apiKey: async () => 'test-key',
    resolveModel: async () => undefined,
  },
}));

const { LocalAgentService } = await import('./agent');
const { AgentBranchCheckoutError } = await import('../../engine/ports/agentErrors');

const makeService = (): InstanceType<typeof LocalAgentService> => {
  const svc = new LocalAgentService({
    getSetting: async (_key, schema, fallback) => schema.parse(fallback),
  });
  vi.spyOn(svc, 'defaults').mockResolvedValue({
    force: true,
    sandbox: false,
    timeoutMs: 30,
  });
  return svc;
};

const WORKSPACE = '/tmp/ws';
const BRANCH = 'chore/edge-4894';

/** fetch succeeds, rev-parse answers with a different branch; checkout calls run through `behave`. */
const mockGit = (behave: (args: string[]) => Promise<{ stdout: string; stderr: string }>) => {
  gitRun.mockImplementation(async (args: string[]) => {
    if (args.includes('fetch')) return { stdout: '', stderr: '' };
    if (args.includes('rev-parse')) return { stdout: 'feature/other\n', stderr: '' };
    return behave(args);
  });
};

const checkoutCalls = (): string[][] =>
  gitRun.mock.calls.map(([args]) => args as string[]).filter(args => args.includes('switch'));

describe('LocalAgentService.streamRun', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('cancels and rejects when the run exceeds local_agent.timeout_ms', async () => {
    streamRun.mockImplementation(
      () =>
        new Promise(() => {
          /* never resolves */
        })
    );
    cancelRun.mockResolvedValue(true);

    const svc = makeService();
    await expect(svc.streamRun('run-timeout')).rejects.toMatchObject({
      runId: 'run-timeout',
      timeoutMs: 30,
      name: 'AgentRunTimeoutError',
    });
    expect(cancelRun).toHaveBeenCalledWith('run-timeout');
  });

  it("maps the host's outcome into LocalRunResult (sessionId from agentId, usage from the result)", async () => {
    streamRun.mockResolvedValueOnce({
      result: {
        id: 'run-1',
        status: 'finished',
        result: 'done',
        durationMs: 100,
        model: { id: 'composer-2.5' },
        usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4, totalTokens: 3 },
      },
      agentId: 'agent-9',
    });

    const svc = makeService();
    const out = await svc.streamRun('run-1');
    expect(streamRun).toHaveBeenCalledWith('run-1', expect.anything());
    expect(out.result.status).toBe('finished');
    expect(out.sessionId).toBe('agent-9');
    expect(out.usage).toMatchObject({ inputTokens: 1, outputTokens: 2, durationMs: 100, model: 'composer-2.5' });
  });
});

describe('LocalAgentService.createRun — branch checkout', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  const createWithBranch = (mode?: 'agent' | 'plan') =>
    makeService().createRun({ prompt: 'do the work', workspace: WORKSPACE, branch: BRANCH, mode });

  it('a plain switch success starts the run without further attempts', async () => {
    mockGit(async () => ({ stdout: '', stderr: '' }));

    await createWithBranch();

    expect(checkoutCalls()).toEqual([['-C', WORKSPACE, 'switch', '--end-of-options', BRANCH]]);
    expect(hostCreateRun).toHaveBeenCalledTimes(1);
  });

  it('fetches with an explicit refspec so a narrow clone materializes origin/<branch>', async () => {
    mockGit(async () => ({ stdout: '', stderr: '' }));

    await createWithBranch();

    const fetchCall = gitRun.mock.calls.map(([args]) => args as string[]).find(args => args.includes('fetch'));
    expect(fetchCall).toEqual([
      '-C',
      WORKSPACE,
      'fetch',
      'origin',
      '--end-of-options',
      `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`,
    ]);
  });

  it('no switch when the workspace is already on the branch', async () => {
    gitRun.mockImplementation(async (args: string[]) =>
      args.includes('rev-parse') ? { stdout: `${BRANCH}\n`, stderr: '' } : { stdout: '', stderr: '' }
    );

    await createWithBranch();

    expect(checkoutCalls()).toEqual([]);
    expect(hostCreateRun).toHaveBeenCalledTimes(1);
  });

  it('the branch checked out in another worktree: plain switch → -c (refused, branch exists) → detached origin switch', async () => {
    mockGit(async args => {
      if (args.includes('--detach')) return { stdout: '', stderr: '' };
      throw new Error(`git ${args.join(' ')} failed`);
    });

    await createWithBranch();

    expect(checkoutCalls()).toEqual([
      ['-C', WORKSPACE, 'switch', '--end-of-options', BRANCH],
      ['-C', WORKSPACE, 'switch', '-c', BRANCH, '--end-of-options', `origin/${BRANCH}`],
      ['-C', WORKSPACE, 'switch', '--detach', '--end-of-options', `origin/${BRANCH}`],
    ]);
    expect(hostCreateRun).toHaveBeenCalledTimes(1);
  });

  it('every checkout refused fails the run BEFORE the agent starts', async () => {
    mockGit(async args => {
      throw new Error(`git ${args.join(' ')} failed`);
    });

    await expect(createWithBranch()).rejects.toBeInstanceOf(AgentBranchCheckoutError);
    expect(hostCreateRun).not.toHaveBeenCalled();
  });

  it('plan mode never touches the branch', async () => {
    mockGit(async () => ({ stdout: '', stderr: '' }));

    await createWithBranch('plan');

    expect(checkoutCalls()).toEqual([]);
    expect(hostCreateRun).toHaveBeenCalledTimes(1);
  });
});
