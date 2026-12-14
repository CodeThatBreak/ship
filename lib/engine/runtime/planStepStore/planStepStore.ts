import 'server-only';

import { db } from '../../../db/app';
import type { Prisma } from '@prisma/client';
import type { QueryExecutor } from '../../../db/database';
import { NODE_KEYS } from '../../constants/nodeKeys';
import { PLAN_STEP_STATUS } from '../../constants/vocabulary';
import { ValidationError } from '../../../errors';
import type { PlanStepDelegate, PlanStepInput, PlanStepRow } from './types/planStep';
import { planStepMatchesRefs, unknownPlanStepRefs } from './utils/planStepRefs';
import { toRow } from './utils/toPlanStepRow';

/** SQL store for plan steps (§12 `runtime/stores/`): the plan node's checklist — rows, ordering, and the Markdown projection injected into the build prompt. Owns plan-step reads/writes only; never node status or flow rows. */
export class PlanStepStore {
  async list(flowId: string, tx?: QueryExecutor): Promise<PlanStepRow[]> {
    const rows = await (tx ?? db.prisma).planStep.findMany({
      where: { flowId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toRow);
  }

  /** Pending steps as a Markdown checklist — injected into the build prompt. */
  async markdown(flowId: string): Promise<string> {
    const rows = (await this.list(flowId)).filter(s => s.status === PLAN_STEP_STATUS.PENDING);
    if (!rows.length) return '';
    return rows.map(s => `- [${s.metaId ?? s.id}] ${s.title}${s.detail ? `: ${s.detail}` : ''}`).join('\n');
  }

  /**
   * Sync steps from a plan version's plan-meta into plan_steps.
   * - agent steps are matched across versions by meta_id (so refine keeps a
   *   step's done state when it survives the revision)
   * - manual (user-added) steps are never touched
   * - steps already done keep their status even when re-synced
   * Returns the number of steps the new version contributed.
   */
  async syncFromPlan(flowId: string, artifactId: string, steps: PlanStepInput[]): Promise<number> {
    // One transaction (T26/DF-09): the read snapshot, the per-step
    // update/create loop and the supersede deletes land atomically — a
    // crash or a failed write mid-sync leaves the checklist untouched
    // instead of half-merged.
    return db.transaction(async tx => {
      const existingAgent = (
        await tx.planStep.findMany({
          where: { flowId, origin: 'agent' },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        })
      ).map(toRow);
      const byMetaId = new Map(
        existingAgent.filter((s): s is PlanStepRow & { metaId: string } => s.metaId != null).map(s => [s.metaId, s])
      );
      const seen = new Set<string>();
      const ts = new Date();
      let maxPos =
        (
          await tx.planStep.aggregate({
            where: { flowId },
            _max: { position: true },
          })
        )._max.position ?? -1;

      for (const step of steps) {
        const metaId = step.id ?? null;
        const prev = metaId ? byMetaId.get(metaId) : undefined;
        if (prev) {
          seen.add(prev.id);
          if (prev.status !== PLAN_STEP_STATUS.DONE) {
            await tx.planStep.update({
              where: { id: prev.id },
              data: {
                artifactId,
                title: step.title,
                detail: step.detail ?? null,
                files: step.files ?? [],
                updatedAt: ts,
              },
            });
          } else {
            // keep the record current with the latest plan version, but never reopen done work
            await tx.planStep.update({
              where: { id: prev.id },
              data: { artifactId, updatedAt: ts },
            });
          }
        } else {
          await tx.planStep.create({
            data: {
              id: db.uid('step_'),
              flowId,
              artifactId,
              metaId,
              position: ++maxPos,
              title: step.title,
              detail: step.detail ?? null,
              files: step.files ?? [],
              status: 'pending',
              origin: 'agent',
              createdAt: ts,
              updatedAt: ts,
            },
          });
        }
      }

      // supersede agent steps that vanished from the new plan version
      for (const prev of existingAgent) {
        if (!seen.has(prev.id) && prev.artifactId !== artifactId) {
          await tx.planStep.delete({ where: { id: prev.id } });
        }
      }
      return steps.length;
    });
  }

  /** Replace the full step list from the Plan view's editor (bulk save).
   *  Matched rows update in place (status, origin, meta_id preserved); rows
   *  removed from the editor are deleted. */
  async replace(
    flowId: string,
    artifactId: string | null,
    steps: PlanStepInput[],
    opts: { matchedRows?: Map<number, string> } = {}
  ): Promise<PlanStepRow[]> {
    const ts = new Date();
    const existing = await this.list(flowId);
    const existingById = new Map(existing.map(s => [s.id, s]));
    const matchedRows = opts.matchedRows ?? new Map<number, string>();

    await db.transaction(async tx => {
      const stepTx: PlanStepDelegate = tx.planStep;
      const kept = new Set<string>();

      for (const [i, s] of steps.entries()) {
        const rowId = matchedRows.get(i);
        const prev = rowId ? existingById.get(rowId) : undefined;
        if (prev) {
          kept.add(prev.id);
          await stepTx.update({
            where: { id: prev.id },
            data: {
              artifactId,
              position: i,
              title: s.title,
              detail: s.detail ?? null,
              files: s.files ?? [],
              updatedAt: ts,
            },
          });
        } else {
          const newId = db.uid('step_');
          kept.add(newId);
          await stepTx.create({
            data: {
              id: newId,
              flowId,
              artifactId,
              metaId: null,
              position: i,
              title: s.title,
              detail: s.detail ?? null,
              files: s.files ?? [],
              status: 'pending',
              origin: 'user',
              createdAt: ts,
              updatedAt: ts,
            },
          });
        }
      }

      for (const row of existing) {
        if (kept.has(row.id)) continue;
        await stepTx.delete({ where: { id: row.id } });
      }
    });
    return this.list(flowId);
  }

  async setStatus(
    flowId: string,
    stepId: string,
    status: 'pending' | 'done',
    completedBy: string | null,
    tx?: Prisma.TransactionClient
  ): Promise<boolean> {
    const { count } = await (tx ?? db.prisma).planStep.updateMany({
      where: { id: stepId, flowId },
      data: {
        status,
        completedBy: status === PLAN_STEP_STATUS.DONE ? (completedBy ?? 'manual') : null,
        updatedAt: new Date(),
      },
    });
    return count > 0;
  }

  /**
   * Mark steps done from the build agent's progress report — by the ONE
   * step-id matcher (`planStepRefs`: meta id OR row id, so manual steps
   * addressed by row id check off too; step 05's case-insensitive title
   * salvage stays deleted). Unknown ids are rejected typed BEFORE any
   * mark lands — the same `ValidationError` the
   * `claim_checklist_progress` tool throws — so a hallucinated id never
   * silently vanishes. Emits one lifecycle event summarising what was
   * checked off.
   */
  async markDone(flowId: string, nodeId: string | null, refs: string[]): Promise<number> {
    if (!refs.length) return 0;
    const rows = await this.list(flowId);
    const unknown = unknownPlanStepRefs(rows, refs);
    if (unknown.length > 0) {
      throw new ValidationError(`unknown plan step id(s): ${unknown.join(', ')}`);
    }
    const want = new Set(refs);
    const done: string[] = [];
    for (const s of rows.filter(row => row.status !== PLAN_STEP_STATUS.DONE)) {
      if (planStepMatchesRefs(s, want)) {
        await this.setStatus(flowId, s.id, 'done', NODE_KEYS.BUILD);
        done.push(s.title);
      }
    }
    if (done.length) {
      await db.emitEvent(
        flowId,
        nodeId,
        'lifecycle',
        `build checked off ${done.length} plan step${done.length > 1 ? 's' : ''}: ${done.join('; ')}`
      );
    }
    return done.length;
  }
}
