import "server-only";

import { NODE_KEYS } from "../../constants/nodeKeys";
import { PlanFinalizer } from "../kinds/plan/planFinalizer";
import type { EffectRegistry } from "../../runtime/effects/effectRegistry";
import type { WaitStore } from "../../runtime/waits/waitStore";
import type { SdlcChain } from "./sdlcChain";
import type { ChainHost } from "./types/chainHost";

/**
 * The SDLC builtin chain expressed as effect registrations (step 07,
 * Invariant 8): what happens after each chain stage finishes is DECLARED here
 * once, and the StageRunner / approval door consult the registry — the
 * sequencing is no longer spread across call ordering in the chain's trigger
 * bodies. The implementations stay in their owning modules (`sdlcChain.ts`,
 * the plan kind's `planFinalizer.ts`; the template edges stay the actual
 * stage-ordering data); these registrations name each stage's ownership of
 * its post-finish concern.
 *
 * Registrations (the registry snapshot test pins this exact set):
 * - plan `afterSuccess` / `afterApproval` → the plan finalizer: the latest
 *   plan artifact is marked approved and the template edges advance
 *   (approval off finalizes on publish; the generic approve finalizes the
 *   held one — node-trigger-approval-split plan §4.1).
 * - pipeline (the CI gate) `afterSuccess` → the chain advances the template
 *   edges: gate green → review; the debounced resolve re-arms downstream.
 * - review `afterSuccess` → the edges: review done → resolve-if-open (the
 *   debounced resolve arms its comment wait when the edge activates).
 * - resolve `loopReentry` → the re-gate join: the loop edge's declared
 *   `when` (`nodes.resolve.output.pushed = true`, lint-checked against the
 *   resolve output schema — step 04) + the LoopJoin reset restart the gate;
 *   then the re-arm step — a cycle that left the resolve `done` (a falsy
 *   loop or a gateless graph) re-arms its comment wait, while a loop-reset
 *   resolve is `pending` and skips (B5/B6/B7).
 * - build `afterApproval` AND `afterSuccess` → the MR-create ordering (the
 *   CR-before-gate invariant on BOTH paths): MR creation with the bounded
 *   commit-fix loop completes before the build → gate edge is advanced. The
 *   approval door dispatches `afterApproval` (gate on); the automatic
 *   publish dispatches `afterSuccess` (gate off — node-trigger-approval-split
 *   plan §4.2).
 */
export const registerSdlcEffects = (
  registry: EffectRegistry,
  host: ChainHost,
  chain: SdlcChain,
  waits: Pick<WaitStore, "rearmAfterCycle">,
): void => {
  const planFinalizer = new PlanFinalizer(undefined, host);
  registry.register(NODE_KEYS.PLAN, {
    afterSuccess: (ctx) => planFinalizer.finalize(ctx.flowId, ctx.nodeKey),
    afterApproval: (ctx) => planFinalizer.finalize(ctx.flowId, ctx.nodeKey),
  });
  registry.register(NODE_KEYS.PIPELINE, {
    afterSuccess: async (ctx) => {
      await host.advanceFrom(ctx.flowId, ctx.nodeKey);
    },
  });
  registry.register(NODE_KEYS.REVIEW, {
    afterSuccess: async (ctx) => {
      await host.advanceFrom(ctx.flowId, ctx.nodeKey);
    },
  });
  registry.register(NODE_KEYS.RESOLVE, {
    loopReentry: async (ctx) => {
      await host.advanceFrom(ctx.flowId, ctx.nodeKey);
      // the re-arm AFTER the advance: a loop-fired cycle reset the node to
      // pending (LoopJoin owns it — B6 skip); a falsy loop or a gateless
      // graph left it done — the listener re-arms (B5/B7)
      await waits.rearmAfterCycle(ctx.flowId, ctx.nodeKey);
    },
  });
  registry.register(NODE_KEYS.BUILD, {
    afterSuccess: (ctx) => chain.mrCreateSequence(ctx.flowId, ctx.nodeKey),
    afterApproval: (ctx) => chain.mrCreateSequence(ctx.flowId, ctx.nodeKey),
  });
};
