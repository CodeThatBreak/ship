import 'server-only';

import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import { VERIFY_PROGRESS_ARTIFACT } from './constants/verifyVocabulary';
import { VerifyProgressSchema, type VerifyProgress } from './schema';

/**
 * VerifyProgressStore — the verify node's durable run progress (the
 * GateProgressStore precedent): persisted as the `verify_progress` artifact
 * meta, Zod-validated on both write and read, so a resume keeps the armed
 * deadline instead of re-arming it. Extracted from VerifyNode (the class-size
 * ceiling is shrink-only) — the store owns HOW progress persists; the node
 * loop owns WHEN.
 */
export class VerifyProgressStore {
  constructor(private readonly support: NodeSupport = nodeSupport) {}

  /** The persisted progress FOR THIS NODE INSTANCE (T10 — a sibling verify
   *  node's deadline/budget is never visible), or null when the run never
   *  persisted any (a fresh run). Throws on a present-but-unparseable blob
   *  (loud, never a fabricated default — a corrupt fix budget must not
   *  silently reset). */
  async load(ctx: FlowCtx, nodeId: string): Promise<VerifyProgress | null> {
    const art = await this.support.latestArtifact(ctx.flow.id, VERIFY_PROGRESS_ARTIFACT, {
      nodeId,
    });
    if (!art?.meta) return null;
    return VerifyProgressSchema.parse(art.meta);
  }

  /** Persist one progress snapshot (the loop calls this on every state change). */
  async save(ctx: FlowCtx, nodeId: string, progress: VerifyProgress): Promise<void> {
    await this.support.saveArtifact(
      nodeId,
      ctx.flow.id,
      VERIFY_PROGRESS_ARTIFACT,
      JSON.stringify(progress),
      VerifyProgressSchema.parse(progress)
    );
  }

  /** Episode-end reset: writes the un-armed progress (null deadline, zero
   *  fixes) so the NEXT run — a panel redeploy of the done node, or a retry
   *  after a timeout terminal — arms a fresh window instead of resuming the
   *  finished run's elapsed one. The load-or-arm check treats a null deadline
   *  as fresh-start. Non-timeout failed terminals deliberately do NOT reset:
   *  a user retry resumes the same window + spent budget, crash-resume
   *  likewise. Timeout terminals DO reset (T15) — an elapsed deadline kept
   *  across a failed terminal made every retry fail instantly, forever. */
  async reset(ctx: FlowCtx, nodeId: string): Promise<void> {
    await this.save(
      ctx,
      nodeId,
      VerifyProgressSchema.parse({ phase: 'provisioning', deadlineAt: null, lastEvent: null, fixes: 0 })
    );
  }
}
