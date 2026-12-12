import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../errors';
import type { SandboxRow } from '../../../db/rows';
import { SandboxError } from '../../errors/sandboxError';
import { SANDBOX_PROVIDER, SANDBOX_STATUS } from '../../runtime/sandboxes/constants/sandboxVocabulary';
import { SANDBOX_HTTP_BODY_CAP } from '../../runtime/sandboxes/constants/sandboxLimits';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import { AGENT_TOOL } from '../constants/agentTools';
import type { AgentToolAuth, AgentToolCall } from '../types/tools';
import { agentToolCallSchema } from '../schemas/agentToolCalls';
import { SandboxHttpTool } from './sandboxHttpTool';

// ── harness (the verifyNode.test.ts style: stubbed manager, vi.fn seams;
// the fetch mock follows sandboxManager.test.ts's stubGlobal) ────────────────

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

/** A stubbed SandboxManager: the resolution seam as a vi.fn method. */
const makeManager = (row: SandboxRow | null) => {
  const manager = {
    sandboxForNode: vi.fn().mockResolvedValue(row),
  };
  return { manager: manager as unknown as SandboxManager, sandboxForNode: manager.sandboxForNode };
};

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const httpCall = (overrides: Partial<AgentToolCall> = {}): AgentToolCall => ({
  tool: AGENT_TOOL.SANDBOX_HTTP,
  method: 'GET',
  path: '/api/health',
  ...overrides,
});

describe('SandboxHttpTool.execute', () => {
  it("makes one call against the auth node's own sandbox baseUrl, never following redirects", async () => {
    const { manager, sandboxForNode } = makeManager(runningRow());
    fetchMock.mockResolvedValue(new Response('created', { status: 201 }));

    const result = (await new SandboxHttpTool(manager).execute(
      auth,
      httpCall({ method: 'POST', path: '/api/echo', headers: { 'x-devflow': '1' }, body: '{"a":1}', timeoutMs: 2_000 })
    )) as Record<string, unknown>;

    expect(sandboxForNode).toHaveBeenCalledWith(auth.nodeId);
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:32123/api/echo', {
      method: 'POST',
      headers: { 'x-devflow': '1' },
      body: '{"a":1}',
      redirect: 'manual',
      signal: expect.any(AbortSignal),
    });
    expect(result).toEqual({ status: 201, ok: true, body: 'created' });
  });

  it('reports the status honestly: 3xx with redirect: manual stays ok, 4xx is not ok', async () => {
    const { manager } = makeManager(runningRow());

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/other' } }));
    const redirect = (await new SandboxHttpTool(manager).execute(auth, httpCall())) as Record<string, unknown>;
    expect(redirect.status).toBe(302);
    expect(redirect.ok).toBe(true);

    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 404 }));
    const missing = (await new SandboxHttpTool(manager).execute(auth, httpCall())) as Record<string, unknown>;
    expect(missing.status).toBe(404);
    expect(missing.ok).toBe(false);
    expect(missing.body).toBe('nope');
  });

  it('caps the response body at SANDBOX_HTTP_BODY_CAP', async () => {
    const { manager } = makeManager(runningRow());
    fetchMock.mockResolvedValue(new Response('b'.repeat(SANDBOX_HTTP_BODY_CAP + 100), { status: 200 }));

    const result = (await new SandboxHttpTool(manager).execute(auth, httpCall())) as Record<string, unknown>;

    expect(result.body).toBe('b'.repeat(SANDBOX_HTTP_BODY_CAP));
  });

  it('throws SandboxError not_found when the running row has no baseUrl, without fetching', async () => {
    const { manager } = makeManager(runningRow({ baseUrl: null }));

    const result = new SandboxHttpTool(manager).execute(auth, httpCall());
    await expect(result).rejects.toBeInstanceOf(SandboxError);
    await expect(result).rejects.toMatchObject({ code: 'not_found' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for a missing or non-running sandbox and never fetches', async () => {
    for (const row of [null, runningRow({ status: SANDBOX_STATUS.FAILED })]) {
      const { manager } = makeManager(row);
      await expect(new SandboxHttpTool(manager).execute(auth, httpCall())).rejects.toBeInstanceOf(NotFoundError);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });
});

describe('agentToolCallSchema (sandbox_http boundary)', () => {
  it('rejects a path that does not start with / — the rule lives at the schema layer', () => {
    expect(() =>
      agentToolCallSchema.parse({ tool: AGENT_TOOL.SANDBOX_HTTP, method: 'GET', path: 'api/health' })
    ).toThrow('path must start with /');
  });

  it('applies the schema defaults: method GET, empty headers, null body', () => {
    const parsed = agentToolCallSchema.parse({ tool: AGENT_TOOL.SANDBOX_HTTP, path: '/api/health' });
    expect(parsed).toMatchObject({
      tool: AGENT_TOOL.SANDBOX_HTTP,
      method: 'GET',
      path: '/api/health',
      headers: {},
      body: null,
    });
  });
});
