import "server-only";

import { nodeSupport } from "@/lib/composition/container";
import type { FlowCtx } from "../../../shared/runContext/types/flowContext";
import type { NodeSupport } from "../../../shared/nodeSupport";
import { planSteps } from "../../../../runtime/planStepStore";
import type { PlanStepStore } from "../../../../runtime/planStepStore/planStepStore";
import { ARTIFACT_KIND } from "../../../../constants/vocabulary";
import { AGENT_OUTPUT_FORMAT } from "../../../../constants/declarative";
import { DIFF_FACT_META } from "../../../../facts/constants/diffFactMeta";
import type { MrChecklistItem, MrSummaryFacts } from "./types/mrSummaryFacts";

/**
 * Collects the facts the MR description is composed from — the rows that
 * already exist by the time a change request is opened (the build finished,
 * the checklist was applied, the diff fact was captured).
 *
 * Invariants upheld:
 * - READ-ONLY and DB-only: no git, no host I/O, no writes. It runs BEFORE the
 *   service's host call and outside its persist transaction, so a slow or
 *   missing fact can never fail or lengthen an MR creation that would
 *   otherwise succeed.
 * - BEST-EFFORT PER FACT: each source degrades to "absent" independently. A
 *   flow with no plan has no checklist; a flow whose diff capture failed has
 *   no stat block; the built-in build persists no prose, so it has no agent
 *   summary. The composer omits what is missing rather than the service
 *   failing.
 *
 * Must never: interpret the facts (that is the composer's job), read a raw
 * patch body (only the `--stat` line is published), or throw for a missing
 * row.
 */
export class MrSummaryCollector {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly steps: PlanStepStore = planSteps,
  ) {}

  /**
   * The facts for one change request.
   *
   * @param ctx - the flow context the run belongs to.
   * @param anchorKey - the node that worked before the MR (the dispatch's
   *   `emitNodeKey`). Its published `markdown` output is the agent summary;
   *   null (or a node without one) simply yields no summary section.
   */
  async collect(ctx: FlowCtx, anchorKey: string | null): Promise<MrSummaryFacts> {
    const flowId = ctx.flow.id;
    const [agentSummary, diffStat, checklist] = await Promise.all([
      this.agentSummaryOf(flowId, anchorKey),
      this.diffStatOf(flowId),
      this.checklistOf(flowId),
    ]);
    return { agentSummary, diffStat, checklist };
  }

  /** The anchor node's published markdown — the declarative agent kind's
   *  output contract (`{markdown: string}`, `AGENT_OUTPUT_FORMAT.MARKDOWN`).
   *  The built-in build publishes `{branch, latestArtifact}` instead and keeps
   *  its prose only in transient stream events, so this reads null there by
   *  design. */
  private async agentSummaryOf(flowId: string, anchorKey: string | null): Promise<string | null> {
    if (!anchorKey) return null;
    const node = await this.support.optionalNodeByKey(flowId, anchorKey);
    if (!node?.output) return null;
    const markdown = node.output[AGENT_OUTPUT_FORMAT.MARKDOWN];
    if (typeof markdown !== "string") return null;
    const body = markdown.trim();
    return body ? body : null;
  }

  /** The latest diff fact's `git diff --stat` body (the fact's meta carries
   *  it; the artifact content is the raw patch, which the body never quotes). */
  private async diffStatOf(flowId: string): Promise<string | null> {
    const artifact = await this.support.latestArtifact(flowId, ARTIFACT_KIND.DIFF);
    if (!artifact) return null;
    const meta = artifact.meta;
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
    const stat = (meta as Record<string, unknown>)[DIFF_FACT_META.STAT];
    if (typeof stat !== "string") return null;
    const body = stat.trim();
    return body ? body : null;
  }

  /** The flow's checklist rows in position order, reduced to what the body
   *  renders (title + done). */
  private async checklistOf(flowId: string): Promise<MrChecklistItem[]> {
    const rows = await this.steps.list(flowId);
    return rows.map((row) => ({ title: row.title, done: row.status === "done" }));
  }
}
