import 'server-only';

import { db } from '../../../db/app';
import { nodeSupport } from '@/lib/composition/container';
import type { NodeSupport } from '../../nodes/shared/nodeSupport';
import { ARTIFACT_KIND } from '../../constants/vocabulary';
import { LoopIterationsSchema, type LoopEnterVerdict, type LoopIterations } from './schemas/loopIteration';
import { loopEdgeKey } from './utils/loopCapFor';
import type { TemplateEdgeSpec } from '../../types/template';

/**
 * LoopIterationStore — the durable per-loop-edge iteration ledger (T08,
 * TR-07). The count lives as the `loop_iterations` artifact meta on the
 * edge's target node (the VerifyProgressStore precedent: a bounded loop's
 * spent budget persists as artifact meta, Zod-validated on both write and
 * read), so it survives process restart and is reconstructible by any engine
 * instance — never in-memory state.
 *
 * Invariants: the check-and-spend is one load-persist cycle per entry
 * attempt, run inside the edge-advance journal's claim (StageRunner), so
 * concurrent walks of the same edge cannot double-spend past the cap; the
 * `exceeded` latch makes a re-driven advance idempotent.
 *
 * Must never: reset the count (a manual retry of the failed source re-runs
 * the source and hits the same latched budget loudly — resetting on retry
 * would let retry clicks reopen an unbounded loop), or fabricate an entry
 * for a missing target node row.
 */
export class LoopIterationStore {
  constructor(private readonly support: NodeSupport = nodeSupport) {}

  /** The persisted entries for one target node (empty when the edge never looped). */
  async load(flowId: string, targetNodeKey: string): Promise<LoopIterations> {
    const nodeId = await this.nodeIdOf(flowId, targetNodeKey);
    const art = await this.support.latestArtifact(flowId, ARTIFACT_KIND.LOOP_ITERATIONS, { nodeId });
    if (!art?.meta) return { edges: [] };
    // a present-but-corrupt ledger throws (loud — the verify precedent): a
    // silently reset budget would reopen the unbounded loop this cap exists
    // to close
    return LoopIterationsSchema.parse(art.meta);
  }

  /**
   * Spend one iteration of the edge's budget. Allowed while the spent count
   * is below `cap` (the spend persists BEFORE the cycle re-enters, so a crash
   * mid-cycle never refunds it); at the cap the entry latches `exceeded` and
   * the caller fails the loop deterministically instead of re-entering.
   */
  async tryEnter(flowId: string, edge: TemplateEdgeSpec, cap: number): Promise<LoopEnterVerdict> {
    const nodeId = await this.nodeIdOf(flowId, edge.to);
    const ledger = await this.load(flowId, edge.to);
    const key = loopEdgeKey(edge.from, edge.to);
    const existing = ledger.edges.find(e => loopEdgeKey(e.from, e.to) === key);
    const iteration = existing?.iteration ?? 0;

    if (iteration >= cap) {
      if (!existing?.exceeded) {
        await this.persist(flowId, nodeId, {
          edges: replaceEntry(ledger.edges, { from: edge.from, to: edge.to, iteration, cap, exceeded: true }),
        });
      }
      return { allowed: false, iteration, alreadyExceeded: existing?.exceeded ?? false };
    }

    const spent = iteration + 1;
    await this.persist(flowId, nodeId, {
      edges: replaceEntry(ledger.edges, { from: edge.from, to: edge.to, iteration: spent, cap, exceeded: false }),
    });
    return { allowed: true, iteration: spent };
  }

  private async persist(flowId: string, nodeId: string, ledger: LoopIterations): Promise<void> {
    const validated = LoopIterationsSchema.parse(ledger);
    await this.support.saveArtifact(
      nodeId,
      flowId,
      ARTIFACT_KIND.LOOP_ITERATIONS,
      JSON.stringify(validated),
      validated
    );
  }

  private async nodeIdOf(flowId: string, nodeKey: string): Promise<string> {
    const node = await db.prisma.node.findUnique({
      where: { flowId_nodeKey: { flowId, nodeKey } },
      select: { id: true },
    });
    if (!node) {
      throw new Error(`loop iteration ledger: node ${nodeKey} not found on flow ${flowId}`);
    }
    return node.id;
  }
}

/** Replace one edge's entry in the ledger (append when the edge never looped). */
const replaceEntry = (
  edges: LoopIterations['edges'],
  entry: LoopIterations['edges'][number]
): LoopIterations['edges'] => {
  const key = loopEdgeKey(entry.from, entry.to);
  const rest = edges.filter(e => loopEdgeKey(e.from, e.to) !== key);
  return [...rest, entry];
};
