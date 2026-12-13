import 'server-only';

import type { NodeTriggerRun } from '../../shared/types/nodeTriggerRun';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import { parsePlanArtifactMeta, PlanOutput } from '../plan/schema';
import { NO_PLAN_YET } from './constants/planSource';

/**
 * One plan materialization for a build trigger: the plan node's published
 * artifact (meta validated downstream), or the build instance's evaluated
 * `input_map.plan`. The discriminator is `artifact` — present only on the
 * artifact arm.
 */
type PlanMaterialization =
  | { artifact: { id: string; version: number; content: string; meta: unknown }; content: string }
  | { artifact?: undefined; content: string };

/**
 * BuildTriggerPlanner — the build kind's engine-trigger materialization (the
 * StageRunner input side): the single run a build trigger starts, carrying the
 * plan run's model into it.
 *
 * Role: resolves the plan source — the plan node's published artifact
 * (validated meta, the plan run's model carried through) or, when none
 * exists, the build instance's `input_map.plan` (build-standalone-flows.md
 * A2/A3 — the template's own fallback, so an auto entry build in a plan-less
 * template materializes at flow creation instead of failing there).
 * Plan-meta parsing is a built-in internal — it lives in the kind, never in
 * the engine.
 *
 * Invariants: a CORRUPT plan meta is a typed failure, never a silent fallback
 * (step 05); the model comes from the PLAN node's published output contract,
 * validated, never a blind cast with a silent `?? undefined` fallback (step
 * 04/05); the artifact ALWAYS wins over `input_map` (trade-off 1 — the map is
 * the fallback for plan-less templates, never the override).
 *
 * Must never write node status or read plans other than the plan node's
 * published `plan` artifact and the build instance's own `input_map`.
 */
export class BuildTriggerPlanner {
  constructor(private readonly support: NodeSupport = nodeSupport) {}

  /**
   * Engine-triggered runs (the plan → build edge activation when the plan is
   * approved, or an entry-position auto build at flow creation): the plan
   * from the resolved source. The artifact path keeps the SDLC shape
   * byte-identical (meta validation + the plan run's model); the
   * `input_map.plan` path carries no plan-run model — a mapped plan is
   * author-supplied text with no plan run behind it.
   */
  async triggerRuns(ctx: FlowCtx): Promise<NodeTriggerRun[]> {
    const source = await this.planSource(ctx);
    if (!source) throw new Error(NO_PLAN_YET);

    if (source.artifact) {
      const plan = source.artifact;
      // step 05: a CORRUPT plan meta is a typed failure, not a silent fallback
      if (plan.meta != null) {
        const parsed = parsePlanArtifactMeta(plan.meta);
        if (parsed == null) {
          throw new Error(
            `the approved plan artifact's meta does not satisfy the plan contract. Re-approve a valid plan instead of building from corrupt meta`
          );
        }
      }

      // carry the model selected for the plan run into the build (from plan
      // output) — validated against the PLAN node's published output contract
      // (step 04/05: never a blind cast with a silent `?? undefined` fallback)
      const planNode = await this.support.nodeByType(ctx.flow.id, NODE_KEYS.PLAN);
      const parsedPlanOutput = PlanOutput.safeParse(planNode?.output ?? null);
      const planModel = parsedPlanOutput.success ? (parsedPlanOutput.data.model ?? undefined) : undefined;

      return [
        {
          input: { plan: plan.content, prompt: null, branchName: null, feedback: null, model: planModel ?? null },
        },
      ];
    }

    return [
      {
        input: { plan: source.content, prompt: null, branchName: null, feedback: null, model: null },
      },
    ];
  }

  /**
   * The plan a build can materialize from RIGHT NOW: the plan node
   * artifact's content when one exists, else the build instance's
   * `input_map.plan` (evaluated over the flow context through
   * {@link NodeSupport.evalNodeInputMap}), else null. The engine trigger and
   * the chat panel's materializability probe share this read so the two
   * surfaces cannot drift.
   */
  async materializablePlan(ctx: FlowCtx): Promise<string | null> {
    const source = await this.planSource(ctx);
    return source?.content ?? null;
  }

  /**
   * The approved plan the build runs against — the same upstream read the
   * chain's approve path uses (the plan node's published plan artifact).
   * The chat panel's first turn; the trigger path resolves through
   * {@link planSource} (the map fallback exists only there).
   */
  async approvedPlan(ctx: FlowCtx): Promise<{ id: string; version: number; content: string; meta: unknown }> {
    const plan = await this.support.latestArtifact(ctx.flow.id, 'plan', { nodeType: NODE_KEYS.PLAN });
    if (!plan) throw new Error(NO_PLAN_YET);
    return plan;
  }

  /**
   * The plan source, resolved once for both trigger materialization and the
   * materializability probe. Precedence pinned (build-standalone-flows.md
   * trade-off 1): the plan-node artifact ALWAYS wins over `input_map` — the
   * map is the fallback for plan-less templates, never the override. The map
   * is read off the build INSTANCE's row (built-in instances must use key
   * "build" — the type lookup keeps custom-instance templates correct).
   */
  private async planSource(ctx: FlowCtx): Promise<PlanMaterialization | null> {
    const artifact = await this.support.latestArtifact(ctx.flow.id, 'plan', { nodeType: NODE_KEYS.PLAN });
    if (artifact) return { artifact, content: artifact.content };

    const buildNode = await this.support.nodeByType(ctx.flow.id, NODE_KEYS.BUILD);
    if (!buildNode) return null;
    const mapped = await this.support.evalNodeInputMap(ctx, buildNode.nodeKey);
    const plan = mapped.plan;
    if (typeof plan !== 'string' || !plan.trim()) return null;
    return { content: plan };
  }
}
