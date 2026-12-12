import 'server-only';

import type { SetupContext } from '../types/index';

/**
 * One ordered step of worktree setup. A step either completes (returns
 * human-readable actions) or throws — the executor turns a throw into the
 * non-fatal `{ ok: false, error }` result (never thrown past the engine).
 */
export abstract class SetupStep {
  protected constructor(protected readonly ctx: SetupContext) {}

  abstract readonly label: string;
  abstract run(): Promise<string[]>;
}
