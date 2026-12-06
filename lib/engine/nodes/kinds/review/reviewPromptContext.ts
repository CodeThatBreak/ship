import "server-only";

import { prompts } from "../../../prompts/promptLibrary";
import type { PromptVars } from "../../../prompts/vars/promptVars";
import { NODE_KEYS } from "../../../constants/nodeKeys";
import type { FlowCtx } from "../../shared/nodeSharedExports";
import type { FlowContextHelper } from "../../shared/runContext/flowContextHelper";

/**
 * The review kind's prompt-context builder (prompt-mechanism.md §3.3): the
 * canonical vars shared by `previewPrompt` and `run`, so the preview cannot
 * drift from the prompt a run sends (I7). One vars object keyed by
 * `PromptVarName` — task fields, the developer's extra focus (`dev.message`)
 * and the diff run data.
 */

/**
 * The developer's extra review focus, prefixed with its wrap-up copy. Empty
 * when the developer sent nothing this turn.
 */
export function reviewDevMessage(instructions: string | null | undefined): string {
  return instructions ? `Extra review focus from the developer: ${instructions}` : "";
}

/**
 * The review run's prompt vars. The diff is run data — fetched at run time,
 * so previews pass an empty `mr.diff` (the slot renders empty).
 */
export function buildReviewPromptVars(
  ctx: FlowCtx,
  ctxHelper: FlowContextHelper,
  args: { devMessage: string; diff: string },
): PromptVars {
  return {
    "task.key": ctx.task.key,
    "task.type": ctxHelper.taskLabel(ctx),
    "task.summary": ctx.task.summary,
    "task.context": ctxHelper.taskContext(ctx),
    "dev.message": args.devMessage,
    "mr.diff": args.diff,
  };
}

/** Preview assembly — the same builder, empty run-data slots. */
export function previewReviewPrompt(
  ctx: FlowCtx,
  ctxHelper: FlowContextHelper,
  params: { instructions?: string | null },
  opts: { body: string | null },
) {
  return prompts.assemblePrompt(
    NODE_KEYS.REVIEW,
    buildReviewPromptVars(ctx, ctxHelper, { devMessage: reviewDevMessage(params.instructions), diff: "" }),
    opts,
  );
}
