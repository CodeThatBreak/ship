import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP } from '@/constants/events';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import { SandboxError } from '../../errors/sandboxError';
import type { SandboxHost } from '../../ports/sandboxHost';
import { MAX_CONCURRENT_SANDBOXES } from './constants/sandboxLimits';
import { SANDBOX_PHASE, SANDBOX_PROVIDER, SANDBOX_STATUS } from './constants/sandboxVocabulary';
import type { SandboxProgress, SandboxSpec } from './types/sandboxTypes';
import { SandboxManager } from './sandboxManager';

// ── db mock (hoisted above the static imports) ──────────────────────────────
// The manager reaches the database only through `db.prisma.*` (via the real
// SandboxStore/SandboxActivity against the mock), `db.uid` and `db.emitEvent` —
// the exact seams worktreeManager.test.ts stubs.

const emitEvent = vi.hoisted(() => vi.fn(async () => undefined));
const uid = vi.hoisted(() => vi.fn());
const nodeFindFirst = vi.hoisted(() => vi.fn());
const flowFindUnique = vi.hoisted(() => vi.fn(async () => ({ id: 'flow-1' }) as { id: string } | null));
const sandboxCreate = vi.hoisted(() => vi.fn());
const sandboxFindFirst = vi.hoisted(() => vi.fn());
const sandboxFindUnique = vi.hoisted(() => vi.fn());
const sandboxUpdate = vi.hoisted(() => vi.fn());
const sandboxCount = vi.hoisted(() => vi.fn());
const sandboxFindMany = vi.hoisted(() => vi.fn());

vi.mock('../../../db/app', () => ({
  db: {
    prisma: {
      node: { findFirst: nodeFindFirst },
      flow: { findUnique: flowFindUnique },
      sandbox: {
        create: sandboxCreate,
        findFirst: sandboxFindFirst,
        findUnique: sandboxFindUnique,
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
  status: SANDBOX_STATUS.PROVISIONING,
  baseUrl: null,
  spec: { image: 'node:22' },
  error: null,
  provisionStartedAt: new Date('2026-01-01T00:00:00.000Z'),
  readyAt: null,
  destroyedAt: null,
  phase: null,
  phases: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

/** In-test SandboxHost: async arrow methods recording calls, scriptable status, failing create option. */
class FakeSandboxHost implements SandboxHost {
  readonly createCalls: Array<{ spec: SandboxSpec; containerName: string }> = [];
  readonly destroyCalls: string[] = [];
  readonly restartCalls: string[] = [];
  failCreate = false;
  /** what `status` reports for containers this host created (simulates a container dying mid-provisioning) */
  statusAfterCreate: 'running' | 'exited' = 'running';
  private readonly statusResults = new Map<string, 'running' | 'exited' | 'missing'>();

  create = async (spec: SandboxSpec, containerName: string, progress?: SandboxProgress) => {
    this.createCalls.push({ spec, containerName });
    if (this.failCreate) throw new SandboxError('create_failed', 'docker boom');
    // the real host reports its provisioning phases through the awaited hook
    await progress?.(SANDBOX_PHASE.PULL);
    if (spec.installCommand !== null) await progress?.(SANDBOX_PHASE.INSTALL);
    await progress?.(SANDBOX_PHASE.CREATE);
    this.statusResults.set(containerName, this.statusAfterCreate);
    return { containerName, baseUrl: 'http://127.0.0.1:32123' };
  };

  status = async (containerName: string) => this.statusResults.get(containerName) ?? 'running';

  exec = async (
    containerName: string,
    command: string[],
    opts?: { timeoutMs?: number; env?: Record<string, string> }
  ) => ({
    exitCode: 0,
    stdout: `ran ${command.join(' ')} in ${containerName} (timeout ${opts?.timeoutMs ?? 'default'})`,
    stderr: '',
    timedOut: false,
    durationMs: 1,
  });

  logs = async (containerName: string, tail: number) => `logs tail=${tail} of ${containerName}`;

  restart = async (containerName: string) => {
    this.restartCalls.push(containerName);
  };

  destroy = async (containerName: string) => {
    this.destroyCalls.push(containerName);
    this.statusResults.set(containerName, 'missing');
  };
}

const ctx = { flow: { id: 'flow-1' } } as unknown as FlowCtx;

const spec: SandboxSpec = {
  image: 'node:22',
  worktreeDir: '/worktrees/flow-1',
  containerPort: 3000,
  runCommand: ['npm', 'run', 'dev'],
  installCommand: null,
  env: {},
  cpus: 2,
  memoryMb: 2048,
};

const fetchMock = vi.hoisted(() => vi.fn());

const healthy = () => fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
const unhealthy = () => fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));

beforeEach(() => {
  vi.clearAllMocks();
  uid.mockImplementation((prefix = '') => `${prefix}test`);
  nodeFindFirst.mockResolvedValue({ nodeKey: 'verify-1' });
  sandboxUpdate.mockResolvedValue({});
  sandboxCount.mockResolvedValue(0);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const newManager = (host: FakeSandboxHost) => new SandboxManager(host);

describe('SandboxManager.ensureNodeSandbox', () => {
  it('silently reuses a healthy running sandbox (reused: true, no create, no event)', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' })
    );
    healthy();

    const binding = await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 1_000,
    });

    expect(binding).toEqual({
      sandboxId: 'sbx_1',
      containerName: 'devflow-sbx-node-1',
      baseUrl: 'http://127.0.0.1:32123',
      reused: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:32123/api/health',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(host.createCalls).toEqual([]);
    expect(sandboxCreate).not.toHaveBeenCalled();
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it('adopts a provisioning row with a live container: health-checks, marks running, emits ready', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({ status: SANDBOX_STATUS.PROVISIONING, baseUrl: 'http://127.0.0.1:32123' })
    );
    healthy();

    const binding = await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 1_000,
    });

    expect(binding).toEqual({
      sandboxId: 'sbx_1',
      containerName: 'devflow-sbx-node-1',
      baseUrl: 'http://127.0.0.1:32123',
      reused: true,
    });
    expect(host.createCalls).toEqual([]);
    expect(sandboxCreate).not.toHaveBeenCalled();
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' }),
    });
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox ready at http://127.0.0.1:32123',
      expect.objectContaining({ nodeKey: 'verify-1' }),
      undefined,
      { code: EVENT_CODE.SANDBOX_READY, activityGroup: ACTIVITY_GROUP.SANDBOX }
    );
  });

  it('stamps lifecycle timing: ready_at joins the status write and the ready event carries the EventTiming contract', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({ status: SANDBOX_STATUS.PROVISIONING, baseUrl: 'http://127.0.0.1:32123' })
    );
    healthy();

    await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 1_000,
    });

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.RUNNING, readyAt: expect.any(Date) }),
    });
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox ready at http://127.0.0.1:32123',
      expect.objectContaining({
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: expect.any(String),
        durationMs: expect.any(Number),
      }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
  });

  it('destroys an unhealthy running sandbox and re-creates it', async () => {
    const host = new FakeSandboxHost();
    const existing = prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' });
    sandboxFindFirst
      .mockResolvedValueOnce(existing) // ensure lookup
      .mockResolvedValueOnce(existing); // destroyNodeSandbox lookup
    sandboxCreate.mockResolvedValue(
      prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
    );
    unhealthy(); // the reuse probe — the app crashed inside the live container
    healthy(); // the fresh sandbox's first health probe

    const binding = await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 2_000,
    });

    expect(binding).toEqual({
      sandboxId: 'sbx_2',
      containerName: 'devflow-sbx-test',
      baseUrl: 'http://127.0.0.1:32123',
      reused: false,
    });
    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(host.createCalls).toEqual([{ spec, containerName: 'devflow-sbx-test' }]);
    // row transitions in order: old row destroying → done, new row provisioning(+port) → running
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE }),
    });
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
      }),
    });
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox provisioning (image node:22)…',
      expect.anything(),
      undefined,
      expect.objectContaining({ code: EVENT_CODE.SANDBOX_PROVISIONING, activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox ready at http://127.0.0.1:32123',
      expect.anything(),
      undefined,
      expect.objectContaining({ code: EVENT_CODE.SANDBOX_READY, activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
  });

  it('throws quota and creates nothing when activeCount is at the cap', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(null);
    sandboxCount.mockResolvedValue(MAX_CONCURRENT_SANDBOXES);

    await expect(
      newManager(host).ensureNodeSandbox({ ctx, nodeId: 'node-1', spec, healthPath: '/', healthTimeoutMs: 1_000 })
    ).rejects.toMatchObject({ code: 'quota' });

    expect(host.createCalls).toEqual([]);
    expect(sandboxCreate).not.toHaveBeenCalled();
  });

  it('destroys the sandbox and throws health_timeout when the app never becomes healthy', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst
      .mockResolvedValueOnce(null) // ensure lookup — nothing to reuse
      .mockResolvedValueOnce( // destroyNodeSandbox lookup after the deadline
        prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING, baseUrl: 'http://127.0.0.1:32123' })
      );
    sandboxCreate.mockResolvedValue(
      prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
    );
    fetchMock.mockResolvedValue(new Response(null, { status: 500 })); // never healthy

    await expect(
      newManager(host).ensureNodeSandbox({
        ctx,
        nodeId: 'node-1',
        spec,
        healthPath: '/api/health',
        healthTimeoutMs: 80,
      })
    ).rejects.toMatchObject({ code: 'health_timeout' });

    expect(host.destroyCalls).toEqual(['devflow-sbx-test']);
    expect(sandboxUpdate).toHaveBeenLastCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'health check timed out' }),
    });
  });
});

describe('SandboxManager provisioning phases', () => {
  it('tracks pull → install → create → start as timed steps (row phases + begin/end events)', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(null);
    sandboxCreate.mockResolvedValue(
      prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
    );
    // stateful phases JSONB so recordPhase's read-merge-write accumulates
    let storedPhases: Record<string, unknown> = {};
    sandboxFindUnique.mockImplementation(async () => prismaRow({ id: 'sbx_2', phases: storedPhases }));
    sandboxUpdate.mockImplementation(async ({ data }: { data: { phases?: Record<string, unknown> } }) => {
      if (data.phases !== undefined) storedPhases = data.phases;
      return {};
    });
    unhealthy(); // first probe: the app is still booting
    healthy(); // second probe: the app is up

    await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec: { ...spec, installCommand: ['npm', 'ci'] },
      healthPath: '/api/health',
      healthTimeoutMs: 5_000,
    });

    // every step was stamped as it began; reaching `running` clears the phase
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ phase: SANDBOX_PHASE.PULL }),
    });
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ phase: SANDBOX_PHASE.INSTALL }),
    });
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ phase: SANDBOX_PHASE.CREATE }),
    });
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ phase: SANDBOX_PHASE.START }),
    });
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.RUNNING, phase: null, readyAt: expect.any(Date) }),
    });

    // begin + end events per step; the ends carry the EventTiming contract
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox pulling image node:22…',
      expect.objectContaining({ startedAt: expect.any(String) }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX, code: EVENT_CODE.SANDBOX_PULL_STARTED })
    );
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox pull step ended',
      expect.objectContaining({
        startedAt: expect.any(String),
        finishedAt: expect.any(String),
        durationMs: expect.any(Number),
      }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
    expect(emitEvent).toHaveBeenCalledWith('flow-1', 'node-1', 'lifecycle', 'sandbox installing dependencies…', expect.anything(), undefined, expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX, code: EVENT_CODE.SANDBOX_INSTALL_STARTED }));
    expect(emitEvent).toHaveBeenCalledWith('flow-1', 'node-1', 'lifecycle', 'sandbox install step ended', expect.anything(), undefined, expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX }));
    expect(emitEvent).toHaveBeenCalledWith('flow-1', 'node-1', 'lifecycle', 'sandbox creating container…', expect.anything(), undefined, expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX, code: EVENT_CODE.SANDBOX_CREATE_STARTED }));
    expect(emitEvent).toHaveBeenCalledWith('flow-1', 'node-1', 'lifecycle', 'sandbox create step ended', expect.anything(), undefined, expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX }));
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox starting app http://127.0.0.1:32123…',
      expect.anything(),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX, code: EVENT_CODE.SANDBOX_START_STARTED })
    );
    expect(emitEvent).toHaveBeenCalledWith('flow-1', 'node-1', 'lifecycle', 'sandbox start step ended', expect.anything(), undefined, expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX }));

    // all four completed phases accumulated in the row's `phases` JSONB
    expect(Object.keys(storedPhases).sort()).toEqual(['create', 'install', 'pull', 'start']);
    for (const timing of Object.values(storedPhases)) {
      expect(timing).toMatchObject({
        startedAt: expect.any(String),
        finishedAt: expect.any(String),
        durationMs: expect.any(Number),
      });
    }
  });

  it('a container that exits mid-boot keeps its last phase on the row for debugging', async () => {
    const host = new FakeSandboxHost();
    host.statusAfterCreate = 'exited';
    sandboxFindFirst
      .mockResolvedValueOnce(null) // ensure lookup — nothing to reuse
      .mockResolvedValueOnce( // destroyNodeSandbox lookup after the exit
        prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
      );
    sandboxCreate.mockResolvedValue(
      prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
    );
    // no fetch at all — the container is already gone at the first status check

    await expect(
      newManager(host).ensureNodeSandbox({
        ctx,
        nodeId: 'node-1',
        spec: { ...spec, installCommand: ['npm', 'ci'] },
        healthPath: '/api/health',
        healthTimeoutMs: 1_000,
      })
    ).rejects.toMatchObject({ code: 'create_failed' });

    // install ran (its own one-shot container) and the boot window's `start`
    // phase was closed with its timing before the destroy
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ phase: SANDBOX_PHASE.INSTALL }),
    });
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_2' },
      data: expect.objectContaining({ phase: SANDBOX_PHASE.START }),
    });
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox start step ended',
      expect.objectContaining({ durationMs: expect.any(Number) }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
    // the boot failure is a coded event — the timeline's bring-up step
    // classifies the terminal by code, never by message regex
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox container devflow-sbx-test exited before becoming healthy',
      expect.objectContaining({ container: 'devflow-sbx-test' }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX, code: EVENT_CODE.SANDBOX_BOOT_FAILED })
    );
    expect(host.destroyCalls).toEqual(['devflow-sbx-test']);
  });
});

describe('SandboxManager.destroyNodeSandbox', () => {
  it('is idempotent: a done row and a missing row are no-ops', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst
      .mockResolvedValueOnce(prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' }))
      .mockResolvedValueOnce(prismaRow({ status: SANDBOX_STATUS.DONE }))
      .mockResolvedValueOnce(null);

    const mgr = newManager(host);
    await mgr.destroyNodeSandbox('node-1', { reason: 'node terminal' });
    await mgr.destroyNodeSandbox('node-1');
    await mgr.destroyNodeSandbox('node-1');

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox destroyed (node terminal)',
      expect.objectContaining({ reason: 'node terminal' }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
  });

  it('stamps destroyed_at and the destroyed event carries the up-phase EventTiming', async () => {
    const host = new FakeSandboxHost();
    // the row was ready at 00:00:02 — the up phase runs ready → destroyed
    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
        readyAt: new Date('2026-01-01T00:00:02.000Z'),
      })
    );

    await newManager(host).destroyNodeSandbox('node-1', { reason: 'node terminal' });

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DESTROYING, destroyedAt: expect.any(Date) }),
    });
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox destroyed (node terminal)',
      expect.objectContaining({
        reason: 'node terminal',
        startedAt: '2026-01-01T00:00:02.000Z',
        finishedAt: expect.any(String),
        durationMs: expect.any(Number),
      }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
  });

  it('skips the destroyed event when the flow row is gone (the deleted-flow sweep — no P2003)', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.RUNNING }));
    flowFindUnique.mockResolvedValueOnce(null); // deleteFlow raced this destroy

    await expect(newManager(host).destroyNodeSandbox('node-1', { reason: 'swept: flow no longer exists' })).resolves.toBeUndefined();

    // the container + row transitions still ran — only the flow-scoped emit is skipped
    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(emitEvent).not.toHaveBeenCalled();
  });
});

describe('SandboxManager attempt ownership (T11)', () => {
  it('a destroy conditioned on a superseded attempt leaves the successor-stamped row untouched', async () => {
    const host = new FakeSandboxHost();
    // the successor adopted the row and re-stamped it with ITS attempt token
    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
        spec: { image: 'node:22', attemptId: 'att_successor' },
      })
    );

    await newManager(host).destroyNodeSandbox('node-1', { reason: 'verification superseded', attemptId: 'att_old' });

    expect(host.destroyCalls).toEqual([]);
    expect(sandboxUpdate).not.toHaveBeenCalled();
  });

  it('a destroy conditioned on the owning attempt destroys the row', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        spec: { image: 'node:22', attemptId: 'att_owner' },
      })
    );

    await newManager(host).destroyNodeSandbox('node-1', { reason: 'verification finished', attemptId: 'att_owner' });

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
  });

  it('a previewOnly destroy hits preview-marked rows only — a run-owned row survives Stop preview', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        spec: { image: 'node:22', attemptId: 'att_owner' },
      })
    );

    await newManager(host).destroyNodeSandbox('node-1', { reason: 'preview torn down by user', previewOnly: true });

    expect(host.destroyCalls).toEqual([]);
    expect(sandboxUpdate).not.toHaveBeenCalled();

    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        spec: { image: 'node:22', preview: true },
      })
    );
    await newManager(host).destroyNodeSandbox('node-1', { reason: 'preview torn down by user', previewOnly: true });
    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
  });

  it('stamps the claiming attempt on the created row (spec JSONB) and keeps the host-facing spec clean', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(null);
    sandboxCreate.mockResolvedValue(
      prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
    );
    healthy();

    await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 1_000,
      attemptId: 'att_1',
    });

    expect(sandboxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ spec: expect.objectContaining({ image: 'node:22', attemptId: 'att_1' }) }),
      })
    );
    expect(host.createCalls[0]?.spec).not.toHaveProperty('attemptId');
  });

  it('a preview ensure refuses a run-owned row instead of adopting or destroying it', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
        spec: { image: 'node:22', attemptId: 'att_owner' },
      })
    );

    await expect(
      newManager(host).ensureNodeSandbox({
        ctx,
        nodeId: 'node-1',
        spec,
        healthPath: '/api/health',
        healthTimeoutMs: 1_000,
        preview: true,
      })
    ).rejects.toMatchObject({ code: 'unavailable' });

    expect(host.destroyCalls).toEqual([]);
    expect(host.createCalls).toEqual([]);
    expect(sandboxCreate).not.toHaveBeenCalled();
  });

  it('a run adopting a preview row re-stamps ownership to its attempt (preview marker deleted)', async () => {
    const host = new FakeSandboxHost();
    const previewRow = prismaRow({
      status: SANDBOX_STATUS.RUNNING,
      baseUrl: 'http://127.0.0.1:32123',
      spec: { image: 'node:22', preview: true },
    });
    sandboxFindFirst.mockResolvedValue(previewRow);
    sandboxFindUnique.mockResolvedValue(previewRow); // claimOnAdopt + stampOwner reads
    healthy();

    const binding = await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 1_000,
      attemptId: 'att_adopter',
    });

    expect(binding.reused).toBe(true);
    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ spec: { image: 'node:22', attemptId: 'att_adopter' } }),
    });
  });
});

describe('SandboxManager.exec/logs/restart', () => {
  it('throws not_found for a missing or non-running sandbox', async () => {
    const host = new FakeSandboxHost();
    const mgr = newManager(host);

    sandboxFindFirst.mockResolvedValue(null);
    await expect(mgr.execInNode({ nodeId: 'node-1', command: ['ls'] })).rejects.toMatchObject({ code: 'not_found' });
    await expect(mgr.logsForNode('node-1', 50)).rejects.toMatchObject({ code: 'not_found' });
    await expect(mgr.restartNode('node-1')).rejects.toMatchObject({ code: 'not_found' });

    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.PROVISIONING }));
    await expect(mgr.execInNode({ nodeId: 'node-1', command: ['ls'] })).rejects.toBeInstanceOf(SandboxError);
    await expect(mgr.logsForNode('node-1', 50)).rejects.toMatchObject({ code: 'not_found' });
    await expect(mgr.restartNode('node-1')).rejects.toMatchObject({ code: 'not_found' });

    expect(host.createCalls).toEqual([]);
  });

  it('exec/logs/restart resolve through the running row', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' })
    );
    const mgr = newManager(host);

    const result = await mgr.execInNode({
      nodeId: 'node-1',
      command: ['cat', '/tmp/devflow-verify-output.json'],
      opts: { timeoutMs: 5_000 },
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('cat /tmp/devflow-verify-output.json');

    const logs = await mgr.logsForNode('node-1', 25);
    expect(logs).toContain('tail=25');

    await mgr.restartNode('node-1');
    expect(host.restartCalls).toEqual(['devflow-sbx-node-1']);
  });
});

describe('SandboxManager.describeNode', () => {
  it('returns the row summary + log tail for a running sandbox', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
        spec: { image: 'node:22', containerPort: 3000, cpus: 2, memoryMb: 2048, worktreeDir: '/not/surfaced' },
      })
    );

    const snapshot = await newManager(host).describeNode('node-1', 100);

    expect(snapshot).toEqual({
      status: SANDBOX_STATUS.RUNNING,
      baseUrl: 'http://127.0.0.1:32123',
      logs: 'logs tail=100 of devflow-sbx-node-1',
      provisionStartedAt: '2026-01-01T00:00:00.000Z',
      readyAt: null,
      destroyedAt: null,
      phase: null,
      phases: null,
      containerName: 'devflow-sbx-node-1',
      spec: { image: 'node:22', containerPort: 3000, cpus: 2, memoryMb: 2048 },
      error: null,
    });
  });

  it('reads logs for a provisioning row too (the app is booting inside a live container)', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.PROVISIONING }));

    const snapshot = await newManager(host).describeNode('node-1', 10);

    expect(snapshot).toMatchObject({ status: SANDBOX_STATUS.PROVISIONING, logs: 'logs tail=10 of devflow-sbx-node-1' });
  });

  it('returns null logs for a terminal row (the container is gone) and nulls for no row', async () => {
    const host = new FakeSandboxHost();
    const mgr = newManager(host);

    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.DONE, error: 'verification finished' }));
    expect(await mgr.describeNode('node-1', 50)).toEqual({
      status: SANDBOX_STATUS.DONE,
      baseUrl: null,
      logs: null,
      provisionStartedAt: '2026-01-01T00:00:00.000Z',
      readyAt: null,
      destroyedAt: null,
      phase: null,
      phases: null,
      containerName: 'devflow-sbx-node-1',
      spec: { image: 'node:22', containerPort: null, cpus: null, memoryMb: null },
      // a done row's note is its destroy reason, never surfaced as an error
      error: null,
    });

    sandboxFindFirst.mockResolvedValue(null);
    expect(await mgr.describeNode('node-1', 50)).toEqual({
      status: null,
      baseUrl: null,
      logs: null,
      provisionStartedAt: null,
      readyAt: null,
      destroyedAt: null,
      phase: null,
      phases: null,
      containerName: null,
      spec: null,
      error: null,
    });
  });

  it('surfaces a failed row\u2019s provisioning error, and only a failed row\u2019s', async () => {
    const host = new FakeSandboxHost();
    const mgr = newManager(host);
    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.FAILED, error: 'docker daemon unreachable' }));
    expect((await mgr.describeNode('node-1', 50)).error).toBe('docker daemon unreachable');
  });

  it('a log read that lost a race with a concurrent destroy yields null logs, not a throw', async () => {
    const host = new FakeSandboxHost();
    host.logs = async () => {
      throw new SandboxError('not_found', 'No such container');
    };
    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.RUNNING }));

    const snapshot = await newManager(host).describeNode('node-1', 50);

    expect(snapshot).toEqual({
      status: SANDBOX_STATUS.RUNNING,
      baseUrl: null,
      logs: null,
      provisionStartedAt: '2026-01-01T00:00:00.000Z',
      readyAt: null,
      destroyedAt: null,
      phase: null,
      phases: null,
      containerName: 'devflow-sbx-node-1',
      spec: { image: 'node:22', containerPort: null, cpus: null, memoryMb: null },
      error: null,
    });
  });
});

describe('SandboxManager.awaitNodeHealthy', () => {
  it('resolves the running row and polls its baseUrl to health', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(
      prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' })
    );
    healthy();

    await newManager(host).awaitNodeHealthy('node-1', '/api/health', 1_000);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:32123/api/health',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(host.createCalls).toEqual([]);
  });

  it('throws not_found for a missing or non-running row (no probe)', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(null);
    await expect(newManager(host).awaitNodeHealthy('node-1', '/', 1_000)).rejects.toMatchObject({ code: 'not_found' });

    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.PROVISIONING }));
    await expect(newManager(host).awaitNodeHealthy('node-1', '/', 1_000)).rejects.toMatchObject({ code: 'not_found' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shares the provisioning semantics: a deadline that elapses destroys the sandbox and throws health_timeout', async () => {
    const host = new FakeSandboxHost();
    const running = prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' });
    sandboxFindFirst
      .mockResolvedValueOnce(running) // awaitNodeHealthy's resolve
      .mockResolvedValueOnce(running); // destroyNodeSandbox's lookup after the deadline
    fetchMock.mockResolvedValue(new Response(null, { status: 500 })); // never healthy

    await expect(newManager(host).awaitNodeHealthy('node-1', '/api/health', 80)).rejects.toMatchObject({
      code: 'health_timeout',
    });

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1']);
    expect(sandboxUpdate).toHaveBeenLastCalledWith({
      where: { id: 'sbx_1' },
      data: expect.objectContaining({ status: SANDBOX_STATUS.DONE, error: 'health check timed out' }),
    });
    // the timeout is a coded event — the health step's terminal marker
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'health check timed out: http://127.0.0.1:32123/api/health answered 80ms of probes with no 2xx/3xx',
      expect.objectContaining({ baseUrl: 'http://127.0.0.1:32123', healthPath: '/api/health' }),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX, code: EVENT_CODE.SANDBOX_HEALTH_TIMEOUT })
    );
  });

  it('emits a throttled probe-failure event carrying the probe outcome (404 stays visible without flooding the feed)', async () => {
    const host = new FakeSandboxHost();
    const running = prismaRow({ status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' });
    sandboxFindFirst
      .mockResolvedValueOnce(running) // awaitNodeHealthy's resolve
      .mockResolvedValueOnce(running); // destroyNodeSandbox's lookup after the deadline
    fetchMock.mockResolvedValue(new Response(null, { status: 404 })); // live app, wrong path

    // 2.5s budget at the 2s poll cadence → three probes, all 404
    await expect(newManager(host).awaitNodeHealthy('node-1', '/api/health', 2_500)).rejects.toMatchObject({
      code: 'health_timeout',
    });

    // one probe-failure row (the 15s throttle), carrying the last outcome
    const calls = emitEvent.mock.calls as unknown as Array<
      [string, string, string, string, Record<string, unknown> | undefined, unknown, Record<string, unknown>]
    >;
    const probeRows = calls.filter(call => call[6]?.code === EVENT_CODE.SANDBOX_HEALTH_PROBE_FAILED);
    expect(probeRows).toHaveLength(1);
    expect(probeRows[0][4]).toMatchObject({ detail: 'HTTP 404 at /api/health' });
  });
});

describe('SandboxManager.destroyFlowSandboxes', () => {
  it('terminals every active row of the flow and leaves other flows and inactive rows alone', async () => {
    const host = new FakeSandboxHost();
    sandboxFindMany.mockResolvedValue([
      prismaRow({ id: 'sbx_1', status: SANDBOX_STATUS.RUNNING, baseUrl: 'http://127.0.0.1:32123' }),
      prismaRow({
        id: 'sbx_2',
        nodeId: 'node-2',
        handle: 'devflow-sbx-node-2',
        status: SANDBOX_STATUS.PROVISIONING,
      }),
      prismaRow({
        id: 'sbx_3',
        flowId: 'flow-2',
        nodeId: 'node-3',
        handle: 'devflow-sbx-node-3',
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
      }),
      prismaRow({ id: 'sbx_4', status: SANDBOX_STATUS.DONE }),
      prismaRow({
        id: 'sbx_5',
        nodeId: 'node-5',
        handle: 'devflow-sbx-node-5',
        status: SANDBOX_STATUS.DESTROYING,
      }),
    ]);

    await newManager(host).destroyFlowSandboxes('flow-1', { reason: 'flow finished' });

    expect(host.destroyCalls).toEqual(['devflow-sbx-node-1', 'devflow-sbx-node-2']);
    const doneMarks = sandboxUpdate.mock.calls.filter(
      call => (call[0] as { data: { status: string } }).data.status === SANDBOX_STATUS.DONE
    );
    expect(doneMarks).toHaveLength(2);
    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'lifecycle',
      'sandbox destroyed (flow finished)',
      expect.anything(),
      undefined,
      expect.objectContaining({ activityGroup: ACTIVITY_GROUP.SANDBOX })
    );
  });
});

describe('SandboxManager event codes (Phase 2: docs/plans/event-codes-plan.md)', () => {
  it('provisioning + ready emits carry their codes; the activity group + attempt ride the META column, never data', async () => {
    const host = new FakeSandboxHost();
    sandboxFindFirst.mockResolvedValue(null); // nothing to reuse or adopt — fresh provisioning
    sandboxCreate.mockResolvedValue(
      prismaRow({ id: 'sbx_2', handle: 'devflow-sbx-test', status: SANDBOX_STATUS.PROVISIONING })
    );
    nodeFindFirst.mockResolvedValue({ nodeKey: 'verify-1', attemptId: 'att_1' });
    unhealthy(); // the app is still booting
    healthy(); // the app is up

    await newManager(host).ensureNodeSandbox({
      ctx,
      nodeId: 'node-1',
      spec,
      healthPath: '/api/health',
      healthTimeoutMs: 5_000,
    });

    const calls = emitEvent.mock.calls as unknown as Array<
      [string, string, string, string, Record<string, unknown> | undefined, unknown, Record<string, unknown>]
    >;
    const provisioning = calls.find(call => call[3].startsWith('sandbox provisioning'));
    const ready = calls.find(call => call[3].startsWith('sandbox ready at'));

    // codes on the meta column, merged over the activity meta (activity wins nothing here — caller only supplies code)
    expect(provisioning?.[6]).toEqual({
      code: EVENT_CODE.SANDBOX_PROVISIONING,
      activityGroup: ACTIVITY_GROUP.SANDBOX,
      attemptId: 'att_1',
    });
    expect(ready?.[6]).toEqual({
      code: EVENT_CODE.SANDBOX_READY,
      activityGroup: ACTIVITY_GROUP.SANDBOX,
      attemptId: 'att_1',
    });

    // data keeps the routing key + payload values; the group is NOT dual-written
    expect(provisioning?.[4]).toMatchObject({ image: 'node:22', container: 'devflow-sbx-test', nodeKey: 'verify-1' });
    expect(provisioning?.[4]).not.toHaveProperty('activityGroup');
    expect(ready?.[4]).toHaveProperty('nodeKey', 'verify-1');
    expect(ready?.[4]).not.toHaveProperty('activityGroup');
  });
});
