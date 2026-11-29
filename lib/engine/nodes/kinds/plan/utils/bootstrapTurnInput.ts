import 'server-only';

import { PlanInput } from '../schema';

/**
 * The bootstrap (first) turn's input shape — the composer message on the chat
 * path, or the configured `prompt_body` knob on the trigger-materialized auto
 * start (node-trigger-approval-split plan §9). ONE construction shared by
 * `PlanNode.turn` and `PlanTriggerPlanner` so the chat first turn and the
 * auto start build their prompts from the same input contract, never a
 * duplicated shape.
 */
export const planBootstrapTurnInput = (body: string | null): PlanInput =>
  PlanInput.parse({ prompt: body, promptIsBody: true });
