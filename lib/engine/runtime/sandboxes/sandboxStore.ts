import 'server-only';

import { Prisma } from '@prisma/client';

import { db } from '../../../db/app';
import { jsonInput, parseRow, parseRows } from '../../../db/ormRowHelpers';
import { SandboxRow } from '../../../db/rows';
import {
  SANDBOX_STATUS,
  SANDBOX_PROVIDER,
  SANDBOX_OWNER_KEY,
  type SandboxPhaseValue,
  type SandboxStatusValue,
} from './constants/sandboxVocabulary';
import type { SandboxOwner, SandboxPhaseTiming, SandboxPhaseTimings } from './types/sandboxTypes';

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
    /** T11 ownership stamp merged into the persisted spec snapshot (the
     *  host-facing spec object the caller passed stays clean) */
    owner?: SandboxOwner;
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
        spec: jsonInput(this.stampSpec(params.spec, params.owner)),
        error: null,
        // provisioning starts at row creation — the row persists BEFORE any
        // container work, so this stamp predates every docker call
        provisionStartedAt: now,
        readyAt: null,
        destroyedAt: null,
        phase: null,
        phases: Prisma.JsonNull,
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

  /** One row by id, or null (e.g. a destroy already won the race). */
  async byId(id: string): Promise<SandboxRow | null> {
    const row = await db.prisma.sandbox.findUnique({ where: { id } });
    return row ? parseRow(SandboxRow, row, `sandbox ${id}`) : null;
  }

  /**
   * The ownership stamp on a row (T11): the attempt token + preview marker
   * in its `spec` JSONB. Legacy rows carry neither — unowned (`null`/`false`),
   * which conditional destroys treat as "not mine" for any claimant.
   */
  ownerOf(row: SandboxRow): SandboxOwner {
    const attemptId = row.spec?.[SANDBOX_OWNER_KEY.ATTEMPT_ID];
    return {
      attemptId: typeof attemptId === 'string' && attemptId.length > 0 ? attemptId : null,
      preview: row.spec?.[SANDBOX_OWNER_KEY.PREVIEW] === true,
    };
  }

  /**
   * Re-stamp a row's ownership (adoption: a run claiming a preview row, or a
   * successor attempt claiming its predecessor's row). The preview marker is
   * deleted when a run claims the row, so a later preview-only destroy can
   * never tear it down. A vanished row is silently skipped.
   */
  async stampOwner(id: string, owner: SandboxOwner): Promise<void> {
    const row = await this.byId(id);
    if (!row) return;
    const spec = this.stampSpec(row.spec ?? {}, owner);
    await db.prisma.sandbox.update({ where: { id }, data: { spec: jsonInput(spec), updatedAt: new Date() } });
  }

  /** Merge an ownership stamp into a spec snapshot (null attempt / cleared
   *  preview delete their keys rather than writing nulls — absent keys are
   *  the unowned/preview-free reads `ownerOf` already handles). */
  private stampSpec(spec: Record<string, unknown>, owner?: SandboxOwner): Record<string, unknown> {
    if (!owner) return spec;
    const stamped: Record<string, unknown> = { ...spec };
    if (owner.attemptId != null) {
      stamped[SANDBOX_OWNER_KEY.ATTEMPT_ID] = owner.attemptId;
    } else {
      delete stamped[SANDBOX_OWNER_KEY.ATTEMPT_ID];
    }
    if (owner.preview) {
      stamped[SANDBOX_OWNER_KEY.PREVIEW] = true;
    } else {
      delete stamped[SANDBOX_OWNER_KEY.PREVIEW];
    }
    return stamped;
  }

  /**
   * Stamp the provisioning step running right now (`phase` column). The
   * manager owns the phase machine — status moves through {@link markStatus},
   * phases through this.
   */
  async markPhase(id: string, phase: SandboxPhaseValue): Promise<void> {
    await db.prisma.sandbox.update({ where: { id }, data: { phase, updatedAt: new Date() } });
  }

  /**
   * Record one completed provisioning step's EventTiming into the row's
   * `phases` JSONB (read-merge-write — the manager is the single writer).
   * A vanished row (destroy won the race) is silently skipped — there is
   * nothing left to record.
   */
  async recordPhase(id: string, phase: SandboxPhaseValue, timing: SandboxPhaseTiming): Promise<void> {
    const row = await this.byId(id);
    if (!row) return;
    const phases = { ...row.phases, [phase]: timing } as SandboxPhaseTimings;
    await db.prisma.sandbox.update({ where: { id }, data: { phases: jsonInput(phases), updatedAt: new Date() } });
  }

  /**
   * Move one row's status (and optionally stamp `baseUrl`/`error`), by id.
   * Patch fields are written only when present in the patch — an absent
   * field keeps its stored value.
   */
  async markStatus(
    id: string,
    status: SandboxStatusValue,
    patch?: {
      baseUrl?: string | null;
      error?: string | null;
      readyAt?: Date;
      destroyedAt?: Date;
      phase?: string | null;
    }
  ): Promise<void> {
    const data: {
      status: SandboxStatusValue;
      updatedAt: Date;
      baseUrl?: string | null;
      error?: string | null;
      readyAt?: Date;
      destroyedAt?: Date;
      phase?: string | null;
    } = {
      status,
      updatedAt: new Date(),
    };
    if (patch?.baseUrl !== undefined) data.baseUrl = patch.baseUrl;
    if (patch?.error !== undefined) data.error = patch.error;
    if (patch?.readyAt !== undefined) data.readyAt = patch.readyAt;
    if (patch?.destroyedAt !== undefined) data.destroyedAt = patch.destroyedAt;
    if (patch?.phase !== undefined) data.phase = patch.phase;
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
