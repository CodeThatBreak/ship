import 'server-only';

import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { NodeDefinition } from '../../nodes/shared/nodeDefinition';
import type { TransitionKey } from '../../runtime/transitions/types/transitions';
import type { TriggerResult, TriggerSource } from '../../runtime/triggers/types/triggerGateway';
import type { EffectCtx, EffectLifecycle } from '../../runtime/effects/types/nodeEffects';

/**
 * The orchestrator surface {@link FlowApprovalService} drives — the engine
 * facade's def resolution, template-graph reads, the keyed transition
 * wrapper and release hooks (a deliberate narrow boundary, not a public API;
 * `FlowEngine` implements it).
 */
export interface ApprovalHost {
  defOf(flowId: string, nodeKey: string): Promise<NodeDefinition>;
  graph(
    flowId: string
  ): Promise<{
    edges: { kind: string; from: string; to: string }[];
    byKey: Map<string, { trigger: { type: string; waitFor?: string } }>;
  } | null>;
  ctx(flowId: string): Promise<FlowCtx>;
  /** the TriggerGateway approval-style door (step 06) — the from-set is the
   *  duplicate fence; a lost approve emits the typed skip event */
  transitionTrigger(params: {
    flowId: string;
    nodeKey: string;
    source: TriggerSource;
    key: TransitionKey;
  }): Promise<TriggerResult>;
  bg(flowId: string, nodeKey: string | null, fn: () => Promise<void>, attemptId?: string | null): void;
  advanceFrom(flowId: string, fromKey: string): Promise<void>;
  /** the raw (unjournaled) edge walk — the approval release's journaled
   *  dispatch runs it under the advance intent's claim (T06) */
  advanceEdges(flowId: string, fromKey: string): Promise<void>;
  /** the effect registry's dispatch door (step 07, Invariant 8) — the
   *  generic approval path consults the registered effects on a won approve;
   *  `true` = an effect claimed the follow-on (it advances the edges itself) */
  runEffect(lifecycle: EffectLifecycle, ctx: EffectCtx): Promise<boolean>;
}
