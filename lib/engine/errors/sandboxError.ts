import 'server-only';

export type SandboxErrorCode =
  | 'unavailable' // docker CLI missing / daemon down
  | 'quota' // MAX_CONCURRENT_SANDBOXES reached
  | 'create_failed'
  | 'health_timeout' // app never became healthy
  | 'not_found'; // no sandbox for this node

export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  constructor(code: SandboxErrorCode, message: string) {
    super(message);
    this.name = 'SandboxError';
    this.code = code;
  }
}
