import 'server-only';

export class AuthedUrlResolutionError extends Error {
  constructor(
    readonly repoUrl: string,
    cause?: unknown
  ) {
    const detail = cause instanceof Error ? cause.message : cause != null ? String(cause) : 'unknown error';
    super(`could not resolve authenticated git URL for "${repoUrl}": ${detail}`);
    this.name = 'AuthedUrlResolutionError';
  }
}
