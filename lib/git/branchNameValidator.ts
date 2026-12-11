import 'server-only';

import { InvalidBranchNameError } from './errors/invalidBranchNameError';
import { gitCommandExecutor } from './commandExecutor/gitCommandExecutor';

/**
 * Branch/ref name validation before a name reaches git argv. Stateless;
 * all members are static.
 */
export class BranchNameValidator {
  /** Fast shape guard before any git argv is built (sync callers). */
  static rejectInvalidShape(name: string): void {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new InvalidBranchNameError('branch name must not be empty');
    }
    if (trimmed.startsWith('-')) {
      throw new InvalidBranchNameError(`branch name must not start with "-": ${trimmed}`);
    }
    if (trimmed.includes('\0')) {
      throw new InvalidBranchNameError('branch name must not contain NUL bytes');
    }
  }

  /**
   * Validate a branch/ref name with git before it reaches argv. Rejects
   * leading `-` and runs `git check-ref-format --branch`.
   */
  static async assertValid(name: string): Promise<void> {
    BranchNameValidator.rejectInvalidShape(name);
    try {
      await gitCommandExecutor.run(['check-ref-format', '--branch', name], { timeout: 5_000 });
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e);
      throw new InvalidBranchNameError(`invalid branch name "${name}": ${detail}`);
    }
  }
}
