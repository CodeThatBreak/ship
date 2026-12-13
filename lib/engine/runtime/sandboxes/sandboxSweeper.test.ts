import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FLOW_STATUS } from '@/constants/flow';
import { NODE_STATUS } from '../../constants/nodeStatus';
import type { SandboxHost } from '../../ports/sandboxHost';
import { SANDBOX_PROVIDER, SANDBOX_STATUS } from './constants/sandboxVocabulary';
import type { SandboxSpec } from './types/sandboxTypes';
import { SandboxManager } from './sandboxManager';
import { SandboxStore } from './sandboxStore';
import { SandboxSweeper } from './sandboxSweeper';

// ── db mock (hoisted above the static imports) ──────────────────────────────
// The sweeper reaches the database only through `db.prisma.flow.findUnique` /
// `db.prisma.node.findUnique` (the worktreeSweeper's direct-lookup style) and
// the real SandboxStore/SandboxManager/SandboxActivity against the mock — the
// exact seams sandboxManager.test.ts stubs.

const emitEvent = vi.hoisted(() => vi.fn(async () => undefined));
const uid = vi.hoisted(() => vi.fn());
const nodeFindFirst = vi.hoisted(() => vi.fn());
const nodeFindUnique = vi.hoisted(() => vi.fn());
const flowFindUnique = vi.hoisted(() => vi.fn());
const sandboxCreate = vi.hoisted(() => vi.fn());
const sandboxFindFirst = vi.hoisted(() => vi.fn());
const sandboxUpdate = vi.hoisted(() => vi.fn());
const sandboxCount = vi.hoisted(() => vi.fn());
const sandboxFindMany = vi.hoisted(() => vi.fn());

vi.mock('../../../db/app', () => ({
  db: {
    prisma: {
      node: { findFirst: nodeFindFirst, findUnique: nodeFindUnique },
      flow: { findUnique: flowFindUnique },
      sandbox: {
        create: sandboxCreate,
        findFirst: sandboxFindFirst,
        update: sandboxUpdate,
        count: sandboxCount,
        findMany: sandboxFindMany,
      },
    },
    uid,
    emitEvent,
  },
}));

/** A representative Prisma row (camelCase client fields, Date timestamps). */
const prismaRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'sbx_1',
  flowId: 'flow-1',
  nodeId: 'node-1',
  provider: SANDBOX_PROVIDER.DOCKER,
  handle: 'devflow-sbx-node-1',
  status: SANDBOX_STATUS.RUNNING,
  baseUrl: 'http://127.0.0.1:32123',
  spec: { image: 'node:22' },
  error: null,
  provisionStartedAt: new Date('2026-01-01T00:00:00.000Z'),
  readyAt: new Date('2026-01-01T00:00:02.000Z'),
  destroyedAt: null,
  phase: null,
  phases: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

/** In-test SandboxHost: async arrow methods recording destroys, scriptable status. */
class FakeSandboxHost implements SandboxHost {
  readonly destroyCalls: string[] = [];
  readonly statusResults = new Map<string, 'running' | 'exited' | 'missing'>();

  create = async (spec: SandboxSpec, containerName: string) => ({ containerName, baseUrl: 'http://127.0.0.1:32123' });

  status = async (containerName: string) => this.statusResults.get(containerName) ?? 'running';

  exec = async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false, durationMs: 1 });

  logs = async (containerName: string, tail: number) => `logs tail=${tail} of ${containerName}`;

  restart = async () => undefined;

  destroy = async (containerName: string) => {
    this.destroyCalls.push(containerName);
    this.statusResults.set(containerName, 'missing');
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  nodeFindFirst.mockResolvedValue({ nodeKey: 'verify-1' });
  nodeFindUnique.mockResolvedValue({ status: NODE_STATUS.RUNNING, leaseUntil: new Date(Date.now() + 60_000) });
  flowFindUnique.mockResolvedValue({ status: FLOW_STATUS.ACTIVE });
  sandboxFindFirst.mockResolvedValue(null);
  sandboxUpdate.mockResolvedValue({});
  sandboxCount.mockResolvedValue(0);
});

/** A sweeper whose destroys run through a REAL manager (the owning destroy
 *  path) against the mocked db, sharing the fake host for liveness checks. */
const newSweeper = (host: FakeSandboxHost) => new SandboxSweeper(new SandboxManager(host), host, new SandboxStore());

describe('SandboxSweeper.sweepSandboxes', () => {
  it('destroys a stale row whose node no longer exists (swept reason recorded, event emitted)', async () => {
    const host = new FakeSandboxHost();
    const row = prismaRow({ status: SANDBOX_STATUS.RUNNING });
    sandboxFindMany.mockResolvedValue([row]);
    sandboxFindFirst.mockResolvedValue(row); // destroyNodeSandbox's forNode lookup
    nodeFindUnique.mockResolvedValue(null); // the node row is gone

    await newSweeper(host).sweepSandboxes();

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'swept: node no longer exists' }),
    });
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox destroyed (swept: node no longer exists)',
      expect.anything(),
      undefined,
      expect.anything()
    );
  });

  it('leaves alone a stale row whose node is still running and whose container answers running', async () => {
    const host = new FakeSandboxHost();
    sandboxFindMany.mockResolvedValue([prismaRow({ status: SANDBOX_STATUS.RUNNING })]);

    await newSweeper(host).sweepSandboxes();

    expect(host.destroyCalls).toEqual([]);
    expect(sandboxUpdate).not.toHaveBeenCalled();
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it('destroys a row whose flow is terminal, without consulting the node status', async () => {
    const host = new FakeSandboxHost();
    const row = prismaRow({ status: SANDBOX_STATUS.RUNNING });
    sandboxFindMany.mockResolvedValue([row]);
    sandboxFindFirst.mockResolvedValue(row); // destroyNodeSandbox's forNode lookup
    flowFindUnique.mockResolvedValue({ status: FLOW_STATUS.DONE });

    await newSweeper(host).sweepSandboxes();

    expect(nodeFindUnique).not.toHaveBeenCalled();
    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'swept: flow is done' }),
    });
  });

  it('destroys a nodeId-null stale row of a terminal flow via the flow path, once per flow — and leaves an active flow\u2019s alone', async () => {
    const host = new FakeSandboxHost();
    const flowRowA = prismaRow({ id: 'sbx_a', nodeId: null, handle: 'devflow-sbx-a' });
    const flowRowB = prismaRow({ id: 'sbx_b', nodeId: null, handle: 'devflow-sbx-b' });
    const fakeManager = {
      destroyNodeSandbox: vi.fn(async () => undefined),
      destroyFlowSandboxes: vi.fn(async () => undefined),
    };
    const sweeper = new SandboxSweeper(fakeManager as unknown as SandboxManager, host, new SandboxStore());

    // terminal flow: both flow-scoped rows die through ONE flow destroy
    sandboxFindMany.mockResolvedValue([flowRowA, flowRowB]);
    flowFindUnique.mockResolvedValue({ status: FLOW_STATUS.FAILED });
    await sweeper.sweepSandboxes();

    expect(fakeManager.destroyFlowSandboxes).toHaveBeenCalledTimes(1);
    expect(fakeManager.destroyFlowSandboxes).toHaveBeenCalledWith('flow-1', { reason: 'swept: flow is failed' });
    expect(fakeManager.destroyNodeSandbox).not.toHaveBeenCalled();

    // active flow: a flow-scoped row is left alone
    fakeManager.destroyFlowSandboxes.mockClear();
    sandboxFindMany.mockResolvedValue([flowRowA]);
    flowFindUnique.mockResolvedValue({ status: FLOW_STATUS.ACTIVE });
    await sweeper.sweepSandboxes();

    expect(fakeManager.destroyFlowSandboxes).not.toHaveBeenCalled();
  });

  it('resumes an interrupted destroy: host destroy replayed, row marked done — no manager involvement', async () => {
    const host = new FakeSandboxHost();
    sandboxFindMany.mockResolvedValue([prismaRow({ status: SANDBOX_STATUS.DESTROYING })]);

    await newSweeper(host).sweepSandboxes();

    expect(flowFindUnique).not.toHaveBeenCalled(); // the resume runs FIRST
    expect(sandboxFindFirst).not.toHaveBeenCalled(); // the manager's destroy paths are not consulted
    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({
        status: SANDBOX_STATUS.DONE,
        error: 'swept: interrupted destroy resumed',
      }),
    });
  });

  it('destroys a row whose node still says running but whose lease expired — a crashed node reclaimed in-process, no restart (T11)', async () => {
    const host = new FakeSandboxHost();
    const row = prismaRow({ status: SANDBOX_STATUS.RUNNING });
    sandboxFindMany.mockResolvedValue([row]);
    sandboxFindFirst.mockResolvedValue(row); // destroyNodeSandbox's forNode lookup
    nodeFindUnique.mockResolvedValue({ status: NODE_STATUS.RUNNING, leaseUntil: new Date(Date.now() - 1_000) });

    await newSweeper(host).sweepSandboxes();

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'swept: node lease expired' }),
    });
  });

  it('destroys a row whose running node carries no lease stamp at all (liveness is lease_until > now, never status)', async () => {
    const host = new FakeSandboxHost();
    const row = prismaRow({ status: SANDBOX_STATUS.RUNNING });
    sandboxFindMany.mockResolvedValue([row]);
    sandboxFindFirst.mockResolvedValue(row);
    nodeFindUnique.mockResolvedValue({ status: NODE_STATUS.RUNNING, leaseUntil: null });

    await newSweeper(host).sweepSandboxes();

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'swept: node lease expired' }),
    });
  });

  it('periodic sweep (reapPreviews: false) keeps a live preview whose node is pending; the startup sweep reaps it', async () => {
    const host = new FakeSandboxHost();
    const row = prismaRow({ status: SANDBOX_STATUS.RUNNING, spec: { image: 'node:22', preview: true } });
    sandboxFindMany.mockResolvedValue([row]);
    sandboxFindFirst.mockResolvedValue(row); // destroyNodeSandbox's forNode lookup (startup sweep below)
    nodeFindUnique.mockResolvedValue({ status: NODE_STATUS.PENDING, leaseUntil: null });

    await newSweeper(host).sweepSandboxes({ reapPreviews: false });

    expect(host.destroyCalls).toEqual([]);
    expect(sandboxUpdate).not.toHaveBeenCalled();

    // startup semantics (default): a preview never survives a restart
    await newSweeper(host).sweepSandboxes();

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
  });

  it('destroys a stale row whose node is running but whose container is dead (the retry re-creates)', async () => {
    const host = new FakeSandboxHost();
    host.statusResults.set('devflow-sbx-node-1', 'exited');
    const row = prismaRow({ status: SANDBOX_STATUS.RUNNING });
    sandboxFindMany.mockResolvedValue([row]);
    sandboxFindFirst.mockResolvedValue(row); // destroyNodeSandbox's forNode lookup

    await newSweeper(host).sweepSandboxes();

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'swept: container is not running' }),
    });
  });
});
