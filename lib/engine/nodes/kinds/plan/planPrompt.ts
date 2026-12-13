import 'server-only';

import { prompts } from '../../../prompts/promptLibrary';
import type { PromptVars } from '../../../prompts/vars/promptVars';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeRow } from '../../../../db/rows';
import { PlanInput } from './schema';
import type { PlanContextBlocks } from './planContext';

/**
 * The plan node's prompts: the whole-plan prompt (verbatim override or base
 * template), the follow-up prompt, and the template variables the run
 * orchestrator records.
 */
export class PlanPromptBuilder {
  constructor(
    private readonly ctxHelper: FlowContextHelper,
    private readonly context: PlanContextBlocks
  ) {}

  /** Whole-plan / pre-publish conversation prompt (`plan_refine` assembly). */
  async refineTurn(ctx: FlowCtx, content: string): Promise<string> {
    // a conversation turn carries no context-picker selection — the whole-mode
    // defaults (task, edits) are the recommendation (§4 "no mode state")
    const contextBlock = await this.context.assemble(ctx, { contextBlocks: [] });
    return prompts.resolve('plan_refine', {
      ...this.ctxHelper.taskPromptVars(ctx),
      'dev.message': content,
      'plan.context': contextBlock,
    });
  }

  /**
   * Whole-plan prompt: verbatim override or base plan template (first run).
   * `config` is the node's merged config — the run-data selection knob
   * (run-data-selection.md §3.1) evaluates inside the assembly on both this
   * run path and the preview path.
   */
  async whole(ctx: FlowCtx, node: NodeRow, input: PlanInput, config: Record<string, unknown> = {}): Promise<string> {
    const refining = Boolean(input.prompt);
    const contextBlock = await this.context.assemble(ctx, input, {
      // the base template body already renders {{task.context}} — a task
      // context block earns its place in {{plan.context}} only on refinement
      // prompts
      skip: refining ? [] : ['task'],
    });
    const vars: PromptVars = {
      ...this.ctxHelper.taskPromptVars(ctx),
      'plan.context': contextBlock,
    };
    if (input.prompt) {
      return input.promptIsBody
        ? prompts.assemblePrompt('plan', vars, { body: input.prompt, config }).final
        : input.prompt;
    }
    return prompts.resolve('plan', vars, undefined, { config });
  }
}
