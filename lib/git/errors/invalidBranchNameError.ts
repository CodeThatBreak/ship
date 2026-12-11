import 'server-only';

export class InvalidBranchNameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBranchNameError';
  }
}
