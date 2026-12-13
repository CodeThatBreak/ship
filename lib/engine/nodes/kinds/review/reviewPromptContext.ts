import 'server-only';

import { prompts } from '../../../prompts/promptLibrary';
import type { PromptVars } from '../../../prompts/vars/promptVars';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';

/**
 * The review kind's prompt-context builder (prompt-mechanism.md §3.3): the
 * canonical vars shared by `previewPrompt` and `run`, so the preview cannot
 * drift from the prompt a run sends (I7). One vars object keyed by
 * `PromptVarName` — task fields, the developer's extra focus (`dev.message`)
 * and the MR run data (the diff and the base ref).
 */

/**
 * The developer's extra review focus, prefixed with its wrap-up copy. Empty
 * when the developer sent nothing this turn.
 */
export const reviewDevMessage = (instructions: string | null | undefined): string =>
  instructions ? `Extra review focus from the developer: ${instructions}` : '';

/**
 * The review run's prompt vars. The diff and the base ref are run data —
 * fetched at run time, so previews pass empty slots (`mr.diff`, `mr.baseRef`
 * render empty). The base ref is the MR's target branch
 * (`changeRequest.targetBranch`), provided by the run — the ref to diff
 * against when the agent derives changes from the repository.
 */
export const buildReviewPromptVars = (
  ctx: FlowCtx,
  ctxHelper: FlowContextHelper,
  args: { devMessage: string; diff: string; baseRef: string }
): PromptVars => ({
    ...ctxHelper.taskPromptVars(ctx),
    'dev.message': args.devMessage,
    'mr.diff': args.diff,
    'mr.baseRef': args.baseRef,
  });

/** Preview assembly — the same builder, empty run-data slots; `config` carries
 * the node's merged config so the preview evaluates the exclusion knob exactly
 * like the run does (run-data-selection.md §3.5). */
export const previewReviewPrompt = (
  ctx: FlowCtx,
  ctxHelper: FlowContextHelper,
  params: { instructions?: string | null },
  opts: { body: string | null; config?: Record<string, unknown> }
) =>
  prompts.assemblePrompt(
    NODE_KEYS.REVIEW,
    buildReviewPromptVars(ctx, ctxHelper, { devMessage: reviewDevMessage(params.instructions), diff: '', baseRef: '' }),
    opts
  );
