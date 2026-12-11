import { describe, expect, it } from 'vitest';
import { BranchNameValidator } from './branchNameValidator';
import { InvalidBranchNameError } from './errors/invalidBranchNameError';

describe('BranchNameValidator', () => {
  it('rejects names that look like git options', () => {
    expect(() => BranchNameValidator.rejectInvalidShape('-master')).toThrow(InvalidBranchNameError);
  });

  it('accepts a normal branch through git check-ref-format', async () => {
    await BranchNameValidator.assertValid('feature/task-60-fix');
  });

  it('rejects invalid ref shapes via git', async () => {
    await expect(BranchNameValidator.assertValid('bad..branch')).rejects.toBeInstanceOf(
      InvalidBranchNameError
    );
  });
});
