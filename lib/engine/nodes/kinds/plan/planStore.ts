import 'server-only';

import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { planSteps } from '../../../runtime/planStepStore';
import type { PlanStepRow } from '../../../runtime/planStepStore/types/planStep';
import { type NodeRow } from '../../../../db/rows';
import { type PlanMeta, parsePlanArtifactMeta } from './schema';
import type { RefinedFrom } from './constants/refine';
import type { LatestPlan } from './types/planTypeExports';
import { RunSupersededError } from '../../../errors/runSupersededError';

/** The meta key stamping a plan artifact with the attempt that wrote it (T13). */
const ATTEMPT_META_KEY = 'attemptId';

type ArtifactRow = { id: string; version: number; content: string; meta: unknown };

const stampedAttemptId = (meta: unknown): string | null => {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const attemptId = (meta as Record<string, unknown>)[ATTEMPT_META_KEY];
  return typeof attemptId === 'string' && attemptId !== '' ? attemptId : null;
};

/**
 * The plan domain's data access + publish seam: the latest plan artifact (with
 * its parsed meta), the live checklist rows, and the two plan-version publish
 * paths (a live run's version + a recovered one — same artifact store,
 * different provenance meta). The one place plan artifacts and `plan_steps`
 * rows are touched on behalf of the plan node; injected into every
 * collaborator so tests can stub it wholesale.
 */
export class PlanStore {
  constructor(private readonly support: NodeSupport) {}

  /**
   * Latest plan artifact + parsed meta. Unparseable/shapeless meta degrades to
   * an EMPTY meta — it never throws.
   */
  async latestPlan(flowId: string, nodeId: string): Promise<LatestPlan | null> {
    const row = await this.support.latestArtifact(flowId, 'plan', { nodeId });
    if (!row) return null;
    // T13: an attempt-stamped artifact is eligible only when it reached a
    // terminal — the node's output blob names the artifact its terminal
    // batch published (`output.latestArtifact`). A stamped row the output
    // does not name was written by an attempt that was superseded (or
    // crashed) between the artifact write and `applyOutcome`; a
    // superseded attempt must never become "latest". Unstamped (legacy)
    // rows keep the plain newest-first read.
    const eligible = stampedAttemptId(row.meta) == null ? row : await this.terminalMatchedPlan(flowId, nodeId);
    if (!eligible) return null;
    return this.parseLatest(eligible);
  }

  /** The newest attempt-stamped artifact the node's terminal output names. */
  private async terminalMatchedPlan(flowId: string, nodeId: string): Promise<ArtifactRow | null> {
    const node = await this.support.nodeById(nodeId);
    const terminalId = node?.output?.latestArtifact;
    if (typeof terminalId !== 'string' || terminalId === '') return null;
    const rows = await this.support.artifactsOfKind(flowId, 'plan', { nodeId });
    return rows.find(r => r.id === terminalId) ?? null;
  }

  private parseLatest(row: ArtifactRow): LatestPlan {
    let meta: PlanMeta = { steps: [] };
    let rawMeta: Record<string, unknown> = {};
    try {
      const m = row.meta ?? null;
      if (m && typeof m === 'object') {
        rawMeta = m as Record<string, unknown>;
        const parsed = parsePlanArtifactMeta(m);
        if (parsed) meta = parsed;
      }
    } catch {
      /* unparseable meta → treated as an empty plan */
    }
    return { art: { id: row.id, version: row.version, content: row.content }, meta, rawMeta };
  }

  /** Live checklist rows (validated) — hand edits included by construction. */
  async liveRows(flowId: string): Promise<PlanStepRow[]> {
    return planSteps.list(flowId);
  }

  /** Compact current-steps list from LIVE checklist rows (hand edits included). */
  stepsText(liveRows: PlanStepRow[]): string {
    if (!liveRows.length) return '(none yet)';
    return liveRows
      .map(r => `- ${r.metaId ?? r.id}: ${r.title}${r.detail ? `, ${r.detail}` : ''} (${r.files?.length ?? 0} files)`)
      .join('\n');
  }

  /**
   * Save the plan artifact and sync the editable step checklist from it (the
   * run path). When the caller holds an attempt token the write is fenced on
   * it (T13): a superseded attempt refuses BEFORE anything is published, and
   * the artifact meta is stamped with the attempt so {@link latestPlan} can
   * tell a terminal-matched version from an orphaned one. (Persisting the
   * artifact inside the terminal batch is blocked by the outcome API: the
   * output blob must name the artifact's id/version, which the batch's
   * `saveArtifact` only mints inside its transaction — see
   * `PlanOutputContract`. The fence + stamp + terminal-matched read close
   * the superseded-write window instead.)
   */
  async persistPlan(args: {
    ctx: Pick<FlowCtx, 'flow'>;
    node: NodeRow;
    userMessage: string;
    text: string;
    planMeta: PlanMeta | null;
    refined?: RefinedFrom;
    attemptId?: string | null;
  }): Promise<{ art: { id: string; version: number }; stepCount: number }> {
    await this.assertAttempt(args.node.id, args.attemptId);
    const art = await this.publish(args, {
      feedback: args.userMessage,
      steps: args.planMeta?.steps ?? undefined,
      ...(args.refined ? { refinedFrom: args.refined } : {}),
      ...(args.attemptId != null ? { [ATTEMPT_META_KEY]: args.attemptId } : {}),
    });
    // re-fence before the checklist sync: a supersede landing after the
    // publish leaves an orphaned (latest-invisible) artifact but must not
    // overwrite the winner's live checklist rows
    await this.assertAttempt(args.node.id, args.attemptId);
    return { art, stepCount: await this.syncSteps(args.ctx.flow.id, art, args.planMeta) };
  }

  /** Throw {@link RunSupersededError} when the node's live attempt moved on. */
  private async assertAttempt(nodeId: string, attemptId: string | null | undefined): Promise<void> {
    if (attemptId == null) return;
    const liveAttemptId = await this.support.nodeAttemptId(nodeId);
    if (liveAttemptId !== attemptId) {
      const liveStatus = (await this.support.nodeStatus(nodeId)) ?? 'unknown';
      throw new RunSupersededError(nodeId, liveStatus, attemptId);
    }
  }

  /** The single artifact-write path both publish paths share. */
  private async publish(
    args: { ctx: Pick<FlowCtx, 'flow'>; node: NodeRow; text: string },
    meta: Record<string, unknown>
  ): Promise<{ id: string; version: number }> {
    return this.support.saveArtifact(args.node.id, args.ctx.flow.id, 'plan', args.text, meta);
  }

  /** Sync the checklist from a plan version's steps (no steps → no-op). */
  private async syncSteps(flowId: string, art: { id: string }, planMeta: PlanMeta | null): Promise<number> {
    return planMeta?.steps?.length ? planSteps.syncFromPlan(flowId, art.id, planMeta.steps) : 0;
  }
}
