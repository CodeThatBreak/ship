import 'server-only';

import { db } from '../../../db/app';
import { jsonInput, parseRow, parseRows } from '../../../db/ormRowHelpers';
import { SandboxRow } from '../../../db/rows';
import { SANDBOX_PROVIDER, SANDBOX_STATUS, type SandboxStatusValue } from './constants/sandboxVocabulary';

/**
 * SandboxStore — durable `sandboxes` row CRUD for the sandbox runtime. The
 * row is the durable truth: a crashed run resumes from it (`forNode`), the
 * quota check counts it (`activeCount`), and the startup sweeper reconciles
 * live containers against it (`listStale`). Every read is Zod-validated
 * through `SandboxRow`, so a corrupt row fails loudly at this boundary
 * instead of leaking a half-shaped sandbox into the manager or the tools.
 *
 * Invariants: a row is created `provisioning` with its resolved spec snapshot
 * (`spec`) and the `docker` provider before any container work starts; a
 * `provisioning`/`running` row is the manager's claim on a live container;
 * status moves only through `markStatus` (the vocabulary lives in
 * `SANDBOX_STATUS`).
 *
 * Must never: shell out to docker (that is the `SandboxHost` port's job),
 * hand back an unparsed row, or invent status values outside the vocabulary.
 */
export class SandboxStore {
  /**
   * Insert one sandbox row: `provisioning`, provider `docker`, with the
   * resolved spec snapshot. The caller (the verify node) always has a
   * nodeId, so it is required here — the column stays nullable for
   * flow-scoped rows later.
   */
  async create(params: {
    flowId: string;
    nodeId: string;
    handle: string;
    spec: Record<string, unknown>;
  }): Promise<SandboxRow> {
    const now = new Date();
    const row = await db.prisma.sandbox.create({
      data: {
        id: db.uid('sbx_'),
        flowId: params.flowId,
        nodeId: params.nodeId,
        provider: SANDBOX_PROVIDER.DOCKER,
        handle: params.handle,
        status: SANDBOX_STATUS.PROVISIONING,
        baseUrl: null,
        spec: jsonInput(params.spec),
        error: null,
        // provisioning starts at row creation — the row persists BEFORE any
        // container work, so this stamp predates every docker call
        provisionStartedAt: now,
        readyAt: null,
        destroyedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return parseRow(SandboxRow, row, `sandbox create for flow ${params.flowId}`);
  }

  /** The node's latest sandbox row (newest first), or null when it has none. */
  async forNode(nodeId: string): Promise<SandboxRow | null> {
    const row = await db.prisma.sandbox.findFirst({
      where: { nodeId },
      orderBy: { createdAt: 'desc' },
    });
    return row ? parseRow(SandboxRow, row, `sandbox for node ${nodeId}`) : null;
  }

  /**
   * Move one row's status (and optionally stamp `baseUrl`/`error`), by id.
   * Patch fields are written only when present in the patch — an absent
   * field keeps its stored value.
   */
  async markStatus(
    id: string,
    status: SandboxStatusValue,
    patch?: { baseUrl?: string | null; error?: string | null; readyAt?: Date; destroyedAt?: Date }
  ): Promise<void> {
    const data: {
      status: SandboxStatusValue;
      updatedAt: Date;
      baseUrl?: string | null;
      error?: string | null;
      readyAt?: Date;
      destroyedAt?: Date;
    } = {
      status,
      updatedAt: new Date(),
    };
    if (patch?.baseUrl !== undefined) data.baseUrl = patch.baseUrl;
    if (patch?.error !== undefined) data.error = patch.error;
    if (patch?.readyAt !== undefined) data.readyAt = patch.readyAt;
    if (patch?.destroyedAt !== undefined) data.destroyedAt = patch.destroyedAt;
    await db.prisma.sandbox.update({ where: { id }, data });
  }

  /** Rows in `provisioning` + `running` — the live-sandbox quota count. */
  async activeCount(): Promise<number> {
    return db.prisma.sandbox.count({
      where: { status: { in: [SANDBOX_STATUS.PROVISIONING, SANDBOX_STATUS.RUNNING] } },
    });
  }

  /** Rows in `provisioning` + `running` + `destroying` — the sweeper's stale set. */
  async listStale(): Promise<SandboxRow[]> {
    const rows = await db.prisma.sandbox.findMany({
      where: { status: { in: [SANDBOX_STATUS.PROVISIONING, SANDBOX_STATUS.RUNNING, SANDBOX_STATUS.DESTROYING] } },
    });
    return parseRows(SandboxRow, rows, 'sandboxes stale rows');
  }
}
