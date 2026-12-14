import 'server-only';

import { EVENT_KIND } from '../../../constants/vocabulary';
import { NODE_STATUS } from '../../../constants/nodeStatus';
import { InputContractError } from '../../../errors/inputContractError';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeTriggerRun } from '../../shared/types/nodeTriggerRun';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import type { NodeRow } from '../../../../db/rows';
import { PlanTurnKind } from './constants/planTurn';
import { PlanPromptBuilder } from './planPrompt';
import { planBootstrapTurnInput } from './utils/bootstrapTurnInput';

/**
 * PlanTriggerPlanner — the plan kind's engine-trigger materialization (the
 * StageRunner input side, node-trigger-approval-split plan §9): the ONE run a
 * plan trigger starts, carrying the materialized INITIAL plan prompt.
 *
 * Role: reads the flow's task context and the configured `prompt_body` knob
 * (read by the def through the same `previewBody` merge the prompt preview
 * uses) and materializes the exact prompt the chat's first turn would build —
 * `PlanPromptBuilder.whole` over the shared bootstrap-turn input. The run
 * input is marked `autoStart` — the ONLY shape `PlanNode.run` accepts.
 *
 * Invariants: a missing task/repo context is a typed
 * `input_contract_violation` event + `InputContractError` (the stage fails
 * loudly), never a silent empty prompt; the prompt is built by the chat
 * first-turn builder, never duplicated here.
 *
 * Must never: write node status, start an agent, or materialize a second
 * prompt source beside `PlanPromptBuilder`.
 */
export class PlanTriggerPlanner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly prompt: PlanPromptBuilder
  ) {}

  /**
   * The engine-triggered run (the start → plan edge activation): the
   * materialized initial prompt plus the turn envelope the chat first turn
   * records, so recovery and the recorded-input audit see the same shape.
   * `config` is the node's merged config (the body + exclusion knobs read one
   * layering, run-data-selection.md §3.5).
   */
  async triggerRuns(
    ctx: FlowCtx,
    node: NodeRow,
    body: string | null,
    config: Record<string, unknown> = {}
  ): Promise<NodeTriggerRun[]> {
    await this.assertTaskContext(ctx, node);
    const materialized = await this.prompt.whole(ctx, node, planBootstrapTurnInput(body), config);
    return [
      {
        input: {
          prompt: materialized,
          promptIsBody: false,
          autoStart: true,
          planTurnKind: PlanTurnKind.PrePublish,
          turnUserMessage: body,
          previousStatus: NODE_STATUS.PENDING,
        },
      },
    ];
  }

  /**
   * The auto start plans FROM the task/repo context — a flow without one has
   * no ticket block to materialize: the typed input-contract violation (the
   * event is emitted here because the stage catch treats an
   * `InputContractError` as "already announced"), never a silent empty
   * prompt.
   */
  private async assertTaskContext(ctx: FlowCtx, node: NodeRow): Promise<void> {
    if (ctx.task?.key?.trim() && ctx.task.summary?.trim()) return;
    const error = new InputContractError({
      nodeKey: node.nodeKey,
      missingField: 'task',
      detail: 'the flow has no task context to plan from. The auto start cannot materialize the plan prompt',
    });
    await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.INPUT_CONTRACT_VIOLATION, error.message, {
      nodeKey: node.nodeKey,
      field: error.missingField,
    });
    throw error;
  }
}
