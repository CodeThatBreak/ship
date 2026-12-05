import "server-only";

/**
 * The typed error for prompt-variable strictness (prompt-mechanism.md §3.5):
 * an unregistered `{{token}}` in engine-authored template text, or a
 * `required` registry var missing/empty at render time, fails the assembly
 * loudly instead of rendering a silent empty string.
 *
 * No factory objects: consumers construct the two shapes through the static
 * makers, which own the exact message copy. Engine catch sites branch on the
 * class to map a failed assembly to a node failure event without parsing the
 * message.
 */
export class PromptVarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromptVarError";
  }

  /** A `required` registry var was missing or empty when its token rendered. */
  static requiredMissing(name: string, nodeKey: string): PromptVarError {
    return new PromptVarError(
      `required prompt variable {{${name}}} was not provided for the ${nodeKey} prompt`,
    );
  }

  /** An unregistered token appeared in engine-authored prompt text. */
  static unknownToken(name: string, nodeKey: string): PromptVarError {
    return new PromptVarError(
      `unknown prompt variable {{${name}}} in engine-authored prompt text (${nodeKey})`,
    );
  }
}
