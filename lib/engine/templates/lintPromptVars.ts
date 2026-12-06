import "server-only";

import { PROMPT_VARS } from "../prompts/vars/promptVars";
import type { LintProblem } from "@/types/templateLint";

/**
 * The `{{...}}` reference rule for prompt bodies (prompt-mechanism.md §3.5):
 * a prompt body renders through the prompt library, so every `{{var}}` must
 * be a registered registry name. An unregistered token never resolves — it
 * renders verbatim and warns at run time (`renderUserBody`) — and a
 * flow-context ref (`task.*` / `nodes.*` / `input.*`) has no provider on the
 * prompt path. Both fail here at authoring time, the same philosophy as
 * `lintRefs`' unknown-reference rule. Registered internal vars
 * (`{{engine.contract}}`) pass: they are locked-block-only, not user-body
 * refs, and the popover never offers them.
 */
export const lintPromptVar = (
  where: string,
  ref: string,
  problems: LintProblem[],
  nodeKey?: string,
): void => {
  if (Object.hasOwn(PROMPT_VARS, ref)) return;
  problems.push({
    where,
    ref,
    message: `unknown prompt variable {{${ref}}} — a prompt body renders the registry variables (the prompt editor's @ list), not flow-context refs`,
    ...(nodeKey ? { nodeKey } : {}),
  });
};
