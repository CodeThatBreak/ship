import "server-only";

import { PromptLibrary } from "../../prompts/promptLibrary/promptLibrary";

/**
 * Append a run-time block to an assembled prompt with the SAME normalization
 * PromptLibrary applies to every assembled block (trim + collapse 3+ newlines),
 * so preview and run stay byte-identical and appended text never leaves double
 * blank runs (prompt-mechanism.md §3.4 — no raw post-assembly concatenation).
 *
 * An empty block (e.g. no tools advertised, no setup note) leaves the prompt
 * unchanged apart from the normalization itself, which is idempotent on an
 * assembled prompt.
 */
export function appendRunBlock(prompt: string, block: string): string {
  return PromptLibrary.normalizeBlock([prompt, block].filter(Boolean).join("\n\n"));
}
