import 'server-only';

export class BaseRefNotFoundError extends Error {
  constructor(
    readonly configuredBranch: string,
    readonly tried: readonly string[]
  ) {
    super(`could not resolve base ref for branch "${configuredBranch}" (tried: ${tried.join(', ')})`);
    this.name = 'BaseRefNotFoundError';
  }
}
