import { describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../errors';
import type { SandboxRow } from '../../../db/rows';
import { SANDBOX_PROVIDER, SANDBOX_STATUS } from '../../runtime/sandboxes/constants/sandboxVocabulary';
import { SANDBOX_LOGS_CAP, SANDBOX_LOGS_DEFAULT_TAIL } from '../../runtime/sandboxes/constants/sandboxLimits';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import { AGENT_TOOL } from '../constants/agentTools';
import type { AgentToolAuth } from '../types/tools';
import { SandboxLogsTool } from './sandboxLogsTool';

// ── harness (the verifyNode.test.ts style: stubbed manager, vi.fn seams) ──────

const auth: AgentToolAuth = {
  flowId: 'flow-1',
  nodeKey: 'verify_1',
  nodeId: 'node-1',
  attemptId: 'attempt-1',
  runRowId: 'run-1',
  defKey: 'nt_verify_1',
};

/** A representative running sandbox row for THIS node (camelCase, ISO ts). */
const runningRow = (overrides: Partial<SandboxRow> = {}): SandboxRow => ({
  id: 'sbx_1',
  flowId: 'flow-1',
  nodeId: 'node-1',
  provider: SANDBOX_PROVIDER.DOCKER,
  handle: 'devflow-sbx-node-1',
  status: SANDBOX_STATUS.RUNNING,
  baseUrl: 'http://127.0.0.1:32123',
  spec: { image: 'node:22' },
  error: null,
  provisionStartedAt: '2026-01-01T00:00:00.000Z',
  readyAt: '2026-01-01T00:00:02.000Z',
  destroyedAt: null,
  phase: null,
  phases: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** A stubbed SandboxManager: the resolution + logs seams as vi.fn methods. */
const makeManager = (row: SandboxRow | null, logs = '') => {
  const manager = {
    sandboxForNode: vi.fn().mockResolvedValue(row),
    logsForNode: vi.fn().mockResolvedValue(logs),
  };
  return { manager: manager as unknown as SandboxManager, ...manager };
};

describe('SandboxLogsTool.execute', () => {
  it("tails the auth node's sandbox logs with the requested tail", async () => {
    const { manager, sandboxForNode, logsForNode } = makeManager(runningRow(), 'line1\nline2');

    const result = (await new SandboxLogsTool(manager).execute(auth, {
      tool: AGENT_TOOL.SANDBOX_LOGS,
      tail: 42,
    })) as Record<string, unknown>;

    expect(sandboxForNode).toHaveBeenCalledWith(auth.nodeId);
    expect(logsForNode).toHaveBeenCalledWith(auth.nodeId, 42);
    expect(result).toEqual({ logs: 'line1\nline2' });
  });

  it(`defaults the tail to SANDBOX_LOGS_DEFAULT_TAIL (${SANDBOX_LOGS_DEFAULT_TAIL}) when the call omits it`, async () => {
    const { manager, logsForNode } = makeManager(runningRow(), '');

    await new SandboxLogsTool(manager).execute(auth, { tool: AGENT_TOOL.SANDBOX_LOGS });

    expect(logsForNode).toHaveBeenCalledWith(auth.nodeId, SANDBOX_LOGS_DEFAULT_TAIL);
  });

  it('caps the returned log blob at SANDBOX_LOGS_CAP', async () => {
    const { manager, logsForNode } = makeManager(runningRow(), 'l'.repeat(SANDBOX_LOGS_CAP + 100));

    const result = (await new SandboxLogsTool(manager).execute(auth, { tool: AGENT_TOOL.SANDBOX_LOGS, tail: 500 })) as {
      logs: string;
    };

    expect(logsForNode).toHaveBeenCalledWith(auth.nodeId, 500);
    expect(result.logs).toBe('l'.repeat(SANDBOX_LOGS_CAP));
  });

  it('throws NotFoundError for a missing or non-running sandbox and never reads logs', async () => {
    for (const row of [null, runningRow({ status: SANDBOX_STATUS.DESTROYING })]) {
      const { manager, logsForNode } = makeManager(row);
      await expect(
        new SandboxLogsTool(manager).execute(auth, { tool: AGENT_TOOL.SANDBOX_LOGS, tail: 10 })
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(logsForNode).not.toHaveBeenCalled();
    }
  });
});
