import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, ValidationError } from '../../../errors';
import type { SandboxRow } from '../../../db/rows';
import { SANDBOX_PROVIDER, SANDBOX_STATUS } from '../../runtime/sandboxes/constants/sandboxVocabulary';
import { SANDBOX_EXEC_MAX_TIMEOUT_MS, SANDBOX_EXEC_OUTPUT_CAP } from '../../runtime/sandboxes/constants/sandboxLimits';
import type { ExecResult } from '../../runtime/sandboxes/types/sandboxTypes';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import { AGENT_TOOL } from '../constants/agentTools';
import type { AgentToolAuth, AgentToolCall } from '../types/tools';
import { agentToolCallSchema } from '../schemas/agentToolCalls';
import { SandboxExecTool } from './sandboxExecTool';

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

const execResult = (overrides: Partial<ExecResult> = {}): ExecResult => ({
  exitCode: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  durationMs: 1,
  ...overrides,
});

/** A stubbed SandboxManager: the resolution + exec seams as vi.fn methods. */
const makeManager = (row: SandboxRow | null, result: ExecResult = execResult()) => {
  const manager = {
    sandboxForNode: vi.fn().mockResolvedValue(row),
    execInNode: vi.fn().mockResolvedValue(result),
  };
  return { manager: manager as unknown as SandboxManager, ...manager };
};

const execCall = (overrides: Partial<AgentToolCall> = {}): AgentToolCall => ({
  tool: AGENT_TOOL.SANDBOX_EXEC,
  command: 'npm run test:e2e',
  timeoutMs: 30_000,
  ...overrides,
});

describe('SandboxExecTool.execute', () => {
  it("resolves the auth node's running sandbox and execs the command through sh -lc", async () => {
    const { manager, sandboxForNode, execInNode } = makeManager(runningRow());
    const result = (await new SandboxExecTool(manager).execute(auth, execCall())) as Record<string, unknown>;

    expect(sandboxForNode).toHaveBeenCalledWith(auth.nodeId);
    expect(execInNode).toHaveBeenCalledWith({
      nodeId: auth.nodeId,
      command: ['sh', '-lc', 'npm run test:e2e'],
      opts: { timeoutMs: 30_000 },
    });
    expect(result).toEqual({ exitCode: 0, stdout: '', stderr: '', timedOut: false });
  });

  it('caps stdout and stderr at SANDBOX_EXEC_OUTPUT_CAP and passes exitCode/timedOut through', async () => {
    const { manager } = makeManager(
      runningRow(),
      execResult({
        exitCode: 1,
        stdout: 'o'.repeat(SANDBOX_EXEC_OUTPUT_CAP + 100),
        stderr: 'e'.repeat(SANDBOX_EXEC_OUTPUT_CAP + 100),
        timedOut: true,
      })
    );

    const result = (await new SandboxExecTool(manager).execute(auth, execCall())) as Record<string, unknown>;

    expect(result.stdout).toBe('o'.repeat(SANDBOX_EXEC_OUTPUT_CAP));
    expect(result.stderr).toBe('e'.repeat(SANDBOX_EXEC_OUTPUT_CAP));
    expect(result.exitCode).toBe(1);
    expect(result.timedOut).toBe(true);
  });

  it('throws NotFoundError for a missing or non-running sandbox and never execs', async () => {
    for (const row of [null, runningRow({ status: SANDBOX_STATUS.PROVISIONING })]) {
      const { manager, execInNode } = makeManager(row);
      await expect(new SandboxExecTool(manager).execute(auth, execCall())).rejects.toBeInstanceOf(NotFoundError);
      expect(execInNode).not.toHaveBeenCalled();
    }
  });

  it('requires a command (the loud guard behind the schema guarantee)', async () => {
    const { manager, execInNode } = makeManager(runningRow());
    await expect(new SandboxExecTool(manager).execute(auth, execCall({ command: undefined }))).rejects.toBeInstanceOf(
      ValidationError
    );
    expect(execInNode).not.toHaveBeenCalled();
  });
});

describe('agentToolCallSchema (sandbox_exec boundary)', () => {
  it('rejects a timeoutMs above SANDBOX_EXEC_MAX_TIMEOUT_MS', () => {
    expect(() =>
      agentToolCallSchema.parse({
        tool: AGENT_TOOL.SANDBOX_EXEC,
        command: 'npm test',
        timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS + 1,
      })
    ).toThrow();
  });

  it('accepts the boundary timeout and a bare command', () => {
    const atCap = agentToolCallSchema.parse({
      tool: AGENT_TOOL.SANDBOX_EXEC,
      command: 'npm test',
      timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS,
    });
    expect(atCap).toMatchObject({ tool: AGENT_TOOL.SANDBOX_EXEC, command: 'npm test' });
    expect(agentToolCallSchema.parse({ tool: AGENT_TOOL.SANDBOX_EXEC, command: 'npm test' })).toMatchObject({
      command: 'npm test',
    });
  });
});
