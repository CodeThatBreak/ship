import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SANDBOX_PHASE, SANDBOX_PROVIDER, SANDBOX_STATUS } from './constants/sandboxVocabulary';
import { SandboxStore } from './sandboxStore';

// ── db mock (hoisted above the static imports) ──────────────────────────────
// The store reaches the database only through `db.prisma.sandbox.*` and
// `db.uid` — the exact seams worktreeRemover.test.ts stubs.

const sandboxCreate = vi.hoisted(() => vi.fn());
const sandboxFindFirst = vi.hoisted(() => vi.fn());
const sandboxFindUnique = vi.hoisted(() => vi.fn());
const sandboxUpdate = vi.hoisted(() => vi.fn());
const sandboxCount = vi.hoisted(() => vi.fn());
const sandboxFindMany = vi.hoisted(() => vi.fn());
const uid = vi.hoisted(() => vi.fn());

vi.mock('../../../db/app', () => ({
  db: {
    prisma: {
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
  provisionStartedAt: null,
  readyAt: null,
  destroyedAt: null,
  phase: null,
  phases: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

/** The same row after `SandboxRow` parsing (Date timestamps → ISO strings). */
const parsedRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'sbx_1',
  flowId: 'flow-1',
  nodeId: 'node-1',
  provider: SANDBOX_PROVIDER.DOCKER,
  handle: 'devflow-sbx-node-1',
  status: SANDBOX_STATUS.PROVISIONING,
  baseUrl: null,
  spec: { image: 'node:22' },
  error: null,
  provisionStartedAt: null,
  readyAt: null,
  destroyedAt: null,
  phase: null,
  phases: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  uid.mockReturnValue('sbx_test');
});

describe('SandboxStore.create', () => {
  it('persists status provisioning + provider docker with the spec snapshot and returns the parsed row', async () => {
    // capture the provision stamp the store generates so the parsed-row
    // assertion can assert the SAME instant survives the round trip
    let provisionStartedAtIso: string | null = null;
    sandboxCreate.mockImplementation(async ({ data }: { data: { provisionStartedAt: Date } }) => {
      provisionStartedAtIso = data.provisionStartedAt.toISOString();
      return prismaRow({ provisionStartedAt: data.provisionStartedAt });
    });

    const row = await new SandboxStore().create({
      flowId: 'flow-1',
      nodeId: 'node-1',
      handle: 'devflow-sbx-node-1',
      spec: { image: 'node:22' },
    });

    expect(sandboxCreate).toHaveBeenCalledWith({
      data: {
        id: 'sbx_test',
        flowId: 'flow-1',
        nodeId: 'node-1',
        provider: SANDBOX_PROVIDER.DOCKER,
        handle: 'devflow-sbx-node-1',
        status: SANDBOX_STATUS.PROVISIONING,
        baseUrl: null,
        spec: { image: 'node:22' },
        error: null,
        provisionStartedAt: expect.any(Date),
        readyAt: null,
        destroyedAt: null,
        phase: null,
        phases: Prisma.JsonNull,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      },
    });
    // parsed through SandboxRow: Date timestamps surface as ISO strings
    expect(row).toEqual(parsedRow({ provisionStartedAt: provisionStartedAtIso }));
    expect(row.status).toBe(SANDBOX_STATUS.PROVISIONING);
    expect(row.provider).toBe(SANDBOX_PROVIDER.DOCKER);
  });
});

describe('SandboxStore.forNode', () => {
  it('returns the newest row for the node (createdAt desc), parsed through SandboxRow', async () => {
    sandboxFindFirst.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.RUNNING }));

    const row = await new SandboxStore().forNode('node-1');

    expect(sandboxFindFirst).toHaveBeenCalledWith({
      where: { nodeId: 'node-1' },
      orderBy: { createdAt: 'desc' },
    });
    expect(row).toEqual(parsedRow({ status: SANDBOX_STATUS.RUNNING }));
  });

  it('returns null when the node has no sandbox row', async () => {
    sandboxFindFirst.mockResolvedValue(null);

    expect(await new SandboxStore().forNode('node-none')).toBeNull();
    expect(sandboxFindFirst).toHaveBeenCalledWith({
      where: { nodeId: 'node-none' },
      orderBy: { createdAt: 'desc' },
    });
  });
});

describe('SandboxStore.markStatus', () => {
  it('writes the status and the patch fields by id', async () => {
    sandboxUpdate.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.RUNNING }));

    await new SandboxStore().markStatus('sbx_1', SANDBOX_STATUS.RUNNING, {
      baseUrl: 'http://127.0.0.1:32123',
      error: null,
    });

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: {
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
        error: null,
        updatedAt: expect.any(Date),
      },
    });
  });

  it('writes only the status when no patch is given', async () => {
    sandboxUpdate.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.FAILED, error: 'boom' }));

    await new SandboxStore().markStatus('sbx_1', SANDBOX_STATUS.FAILED);

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: { status: SANDBOX_STATUS.FAILED, updatedAt: expect.any(Date) },
    });
  });

  it('stamps the lifecycle timing fields when present in the patch', async () => {
    sandboxUpdate.mockResolvedValue(prismaRow({ status: SANDBOX_STATUS.RUNNING }));
    const readyAt = new Date('2026-01-01T00:00:05.000Z');

    await new SandboxStore().markStatus('sbx_1', SANDBOX_STATUS.RUNNING, {
      baseUrl: 'http://127.0.0.1:32123',
      readyAt,
    });

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: {
        status: SANDBOX_STATUS.RUNNING,
        baseUrl: 'http://127.0.0.1:32123',
        readyAt,
        updatedAt: expect.any(Date),
      },
    });
  });
});

describe('SandboxStore.markPhase', () => {
  it('stamps the provisioning step running right now', async () => {
    sandboxUpdate.mockResolvedValue(prismaRow({ phase: 'install' }));

    await new SandboxStore().markPhase('sbx_1', SANDBOX_PHASE.INSTALL);

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: { phase: SANDBOX_PHASE.INSTALL, updatedAt: expect.any(Date) },
    });
  });
});

describe('SandboxStore.recordPhase', () => {
  it('merges the completed step timing into the existing phases JSONB', async () => {
    sandboxFindUnique.mockResolvedValue(
      prismaRow({ phases: { pull: { startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:05.000Z', durationMs: 5000 } } })
    );

    await new SandboxStore().recordPhase('sbx_1', SANDBOX_PHASE.CREATE, {
      startedAt: '2026-01-01T00:00:05.000Z',
      finishedAt: '2026-01-01T00:00:07.000Z',
      durationMs: 2000,
    });

    expect(sandboxUpdate).toHaveBeenCalledWith({
      where: { id: 'sbx_1' },
      data: {
        phases: {
          pull: { startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:05.000Z', durationMs: 5000 },
          create: { startedAt: '2026-01-01T00:00:05.000Z', finishedAt: '2026-01-01T00:00:07.000Z', durationMs: 2000 },
        },
        updatedAt: expect.any(Date),
      },
    });
  });

  it('skips the record when the row is already gone (a destroy won the race)', async () => {
    sandboxFindUnique.mockResolvedValue(null);

    await new SandboxStore().recordPhase('sbx_gone', SANDBOX_PHASE.START, {
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      durationMs: 1000,
    });

    expect(sandboxUpdate).not.toHaveBeenCalled();
  });
});

describe('SandboxStore.activeCount', () => {
  it('counts only provisioning + running rows', async () => {
    sandboxCount.mockResolvedValue(2);

    const count = await new SandboxStore().activeCount();

    expect(sandboxCount).toHaveBeenCalledWith({
      where: { status: { in: [SANDBOX_STATUS.PROVISIONING, SANDBOX_STATUS.RUNNING] } },
    });
    expect(count).toBe(2);
  });
});

describe('SandboxStore.listStale', () => {
  it('returns provisioning + running + destroying rows, parsed through SandboxRow', async () => {
    sandboxFindMany.mockResolvedValue([
      prismaRow({ id: 'sbx_1', status: SANDBOX_STATUS.PROVISIONING }),
      prismaRow({ id: 'sbx_2', status: SANDBOX_STATUS.RUNNING }),
      prismaRow({ id: 'sbx_3', status: SANDBOX_STATUS.DESTROYING }),
    ]);

    const rows = await new SandboxStore().listStale();

    expect(sandboxFindMany).toHaveBeenCalledWith({
      where: {
        status: {
          in: [SANDBOX_STATUS.PROVISIONING, SANDBOX_STATUS.RUNNING, SANDBOX_STATUS.DESTROYING],
        },
      },
    });
    expect(rows).toEqual([
      parsedRow({ id: 'sbx_1', status: SANDBOX_STATUS.PROVISIONING }),
      parsedRow({ id: 'sbx_2', status: SANDBOX_STATUS.RUNNING }),
      parsedRow({ id: 'sbx_3', status: SANDBOX_STATUS.DESTROYING }),
    ]);
  });

  it('returns an empty list when nothing is stale', async () => {
    sandboxFindMany.mockResolvedValue([]);

    expect(await new SandboxStore().listStale()).toEqual([]);
  });
});
