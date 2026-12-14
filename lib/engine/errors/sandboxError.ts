import 'server-only';

import type { SandboxErrorCode } from './types/sandboxErrorTypes';

/**
 * Thrown by the sandbox runtime when provisioning, execution, or teardown of
 * a sandbox cannot proceed. `code` is the stable discriminator callers map to
 * node outcomes and lifecycle events — a sandbox failure is always a typed,
 * loud failure: the runtime never falls back to the developer's checkout and
 * never swallows a teardown error.
 */
export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  constructor(code: SandboxErrorCode, message: string) {
    super(message);
    this.name = 'SandboxError';
    this.code = code;
  }
}
