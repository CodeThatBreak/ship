import { afterEach, describe, expect, it, vi } from 'vitest';

const cancelRun = vi.fn();
const createRun = vi.fn();
const getRun = vi.fn();
const reattachRun = vi.fn();
const pumpRun = vi.fn();
const hasActiveRun = vi.fn();

vi.mock('../cursorSdk', () => ({
  cursorAgent: {
    hasActiveRun,
    createRun,
    streamRun: vi.fn(),
    cancelRun,
    getRun,
    reattachRun,
    pumpRun,
  },
}));

const { CursorClient } = await import('./client');
const { AgentRunLookupError } = await import('../../engine/ports/agentErrors');

describe('CursorClient', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('propagates cancelRun boolean from the SDK service', async () => {
    cancelRun.mockResolvedValueOnce(false);
    cancelRun.mockResolvedValueOnce(true);

    const client = new CursorClient();
    await expect(client.cancelRun('bc-1', 'run-1')).resolves.toBe(false);
    await expect(client.cancelRun('bc-1', 'run-2')).resolves.toBe(true);
    expect(cancelRun).toHaveBeenCalledWith('run-1', 'bc-1');
    expect(cancelRun).toHaveBeenCalledWith('run-2', 'bc-1');
  });

  it('followUp forwards the resolved model selection to the resumed run', async () => {
    createRun.mockResolvedValueOnce({ agentId: 'bc-1', runId: 'run-9' });

    const client = new CursorClient();
    await expect(client.followUp('bc-1', 'continue', 'plan', 'claude-sonnet-4[fast=true]')).resolves.toEqual({
      run: { id: 'run-9' },
    });
    expect(createRun).toHaveBeenCalledWith({
      prompt: 'continue',
      mode: 'plan',
      resumeAgentId: 'bc-1',
      model: { id: 'claude-sonnet-4', params: [{ id: 'fast', value: 'true' }] },
    });
  });

  it('followUp without a model leaves the agent model unset', async () => {
    createRun.mockResolvedValueOnce({ agentId: 'bc-1', runId: 'run-10' });

    const client = new CursorClient();
    await client.followUp('bc-1', 'continue');
    expect(createRun).toHaveBeenCalledWith({
      prompt: 'continue',
      mode: undefined,
      resumeAgentId: 'bc-1',
      model: undefined,
    });
  });

  it('streamRun throws lookup errors instead of treating them as still running', async () => {
    hasActiveRun.mockReturnValue(false);
    reattachRun.mockResolvedValue(null);
    const lookupErr = new AgentRunLookupError('auth failed', 'run-x', 'bc-x');
    getRun.mockResolvedValue({ state: 'unavailable', error: lookupErr });

    const client = new CursorClient();
    await expect(client.streamRun('bc-x', 'run-x')).rejects.toBe(lookupErr);
  });
});
