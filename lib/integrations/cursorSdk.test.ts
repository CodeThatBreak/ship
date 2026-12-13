import { afterEach, describe, expect, it, vi } from 'vitest';

const getRunMock = vi.fn();
const waitMock = vi.fn();

vi.mock('./cursor/credentials', () => ({
  cursorCredentials: {
    apiKey: () => 'test-key',
    isStored: () => true,
  },
}));

vi.mock('@cursor/sdk', () => ({
  Agent: {
    getRun: getRunMock,
  },
  Cursor: { models: { list: vi.fn() } },
}));

const { CursorAgentService } = await import('./cursorSdk');
const { AgentRunLookupError, AgentRunTimeoutError } = await import('../engine/ports/agentErrors');

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
const assistantMessage = (text: string) =>
  ({ type: 'assistant', message: { content: [{ type: 'text', text }] } }) as never;

describe('CursorAgentService.getRun', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('returns unavailable with AgentRunLookupError when the SDK throws', async () => {
    getRunMock.mockRejectedValueOnce(new Error('401 unauthorized'));

    const svc = new CursorAgentService();
    const query = await svc.getRun('bc-agent', 'run-1');

    expect(query).toEqual({
      state: 'unavailable',
      error: expect.any(AgentRunLookupError),
    });
    if (query.state !== 'unavailable') throw new Error('expected unavailable');
    expect(query.error.message).toContain('401 unauthorized');
    expect(query.error.runId).toBe('run-1');
  });

  it('returns running when the cloud run is still in flight', async () => {
    getRunMock.mockResolvedValueOnce({ status: 'running', wait: waitMock });

    const svc = new CursorAgentService();
    await expect(svc.getRun('bc-agent', 'run-2')).resolves.toEqual({ state: 'running' });
  });
});

describe('CursorAgentService — run deadlines (T27)', () => {
  it('a stalled cloud stream fails typed after the idle deadline and cancels the run', async () => {
    const cancel = vi.fn(async () => {});
    const run = {
      id: 'run-stall',
      cancel,
      wait: () => new Promise(() => {}),
      stream: async function* () {
        await new Promise(() => {});
      },
    };

    const svc = new CursorAgentService({ cloudStreamIdleTimeoutMs: 30, cloudRunTimeoutMs: 10_000 });
    const error: InstanceType<typeof AgentRunTimeoutError> = await svc.pumpRun(run as never).then(
      () => {
        throw new Error('expected a rejection');
      },
      (e: unknown) => e as InstanceType<typeof AgentRunTimeoutError>
    );
    expect(error).toBeInstanceOf(AgentRunTimeoutError);
    expect(error).toMatchObject({ name: 'AgentRunTimeoutError', runId: 'run-stall', timeoutMs: 30 });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('a normal long run is unaffected: messages arriving inside the idle window reset it', async () => {
    const cancel = vi.fn(async () => {});
    const run = {
      id: 'run-long',
      cancel,
      wait: async () => ({ id: 'run-long', status: 'finished', result: 'done' }),
      stream: async function* () {
        // 5 messages 15ms apart: total ~75ms > the 30ms idle bound, but no
        // single gap exceeds it — the run must NOT be timed out.
        for (let i = 0; i < 5; i++) {
          await sleep(15);
          yield assistantMessage(`msg-${i}`);
        }
      },
    };

    const svc = new CursorAgentService({ cloudStreamIdleTimeoutMs: 30, cloudRunTimeoutMs: 10_000 });
    const texts: string[] = [];
    const result = await svc.pumpRun(run as never, { onAssistant: t => texts.push(t) });
    expect(texts).toEqual(['msg-0', 'msg-1', 'msg-2', 'msg-3', 'msg-4']);
    expect(result.status).toBe('finished');
    expect(cancel).not.toHaveBeenCalled();
  });

  it('a stream that keeps trickling still fails at the wall-clock cap', async () => {
    const cancel = vi.fn(async () => {});
    const run = {
      id: 'run-trickle',
      cancel,
      wait: () => new Promise(() => {}),
      stream: async function* () {
        for (;;) {
          await sleep(10);
          yield assistantMessage('tick');
        }
      },
    };

    const svc = new CursorAgentService({ cloudStreamIdleTimeoutMs: 10_000, cloudRunTimeoutMs: 45 });
    const error: InstanceType<typeof AgentRunTimeoutError> = await svc.pumpRun(run as never).then(
      () => {
        throw new Error('expected a rejection');
      },
      (e: unknown) => e as InstanceType<typeof AgentRunTimeoutError>
    );
    expect(error).toBeInstanceOf(AgentRunTimeoutError);
    expect(error.runId).toBe('run-trickle');
    expect(cancel).toHaveBeenCalled();
  });

  it('a stalled getRun probe surfaces unavailable with AgentRunTimeoutError', async () => {
    getRunMock.mockResolvedValueOnce({ status: 'finished', wait: () => new Promise(() => {}) });

    const svc = new CursorAgentService({ cloudProbeTimeoutMs: 30 });
    const query = await svc.getRun('bc-agent', 'run-probe');
    if (query.state !== 'unavailable') throw new Error('expected unavailable');
    expect(query.error).toBeInstanceOf(AgentRunTimeoutError);
    expect(query.error).toMatchObject({ runId: 'run-probe', timeoutMs: 30 });
  });

  it('a stalled inspectLocalRun probe rejects typed', async () => {
    getRunMock.mockResolvedValueOnce({ status: 'finished', wait: () => new Promise(() => {}) });

    const svc = new CursorAgentService({ cloudProbeTimeoutMs: 30 });
    const error: unknown = await svc.inspectLocalRun('agent-1', 'run-inspect', process.cwd()).then(
      () => {
        throw new Error('expected a rejection');
      },
      (e: unknown) => e as InstanceType<typeof AgentRunTimeoutError>
    );
    expect(error).toBeInstanceOf(AgentRunTimeoutError);
    expect(error).toMatchObject({ runId: 'run-inspect', timeoutMs: 30 });
  });
});

describe('CursorAgentService.pumpRun', () => {
  it('swallows a late wait() rejection when stream() throws', async () => {
    const doneReject = vi.fn();
    const run = {
      wait: () =>
        new Promise((_resolve, reject) => {
          doneReject.mockImplementation(reject);
          setTimeout(() => reject(new Error('wait failed')), 5);
        }),
      stream: async function* () {
        throw new Error('stream blew up');
      },
    };

    const svc = new CursorAgentService();
    await expect(svc.pumpRun(run as never)).rejects.toThrow('stream blew up');
    await new Promise(r => setTimeout(r, 20));
  });
});

describe('CursorAgentService.releaseRun', () => {
  it('releaseRun is idempotent', () => {
    const svc = new CursorAgentService();
    expect(() => svc.releaseRun('missing')).not.toThrow();
  });
});
