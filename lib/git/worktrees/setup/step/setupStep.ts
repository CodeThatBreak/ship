import 'server-only';

import type { SetupContext, SetupStepKey } from '../types/index';

/**
 * One ordered step of worktree setup. A step either completes (returns
 * human-readable actions) or throws — the executor turns a throw into the
 * non-fatal `{ ok: false, error }` result (never thrown past the engine).
 */
export abstract class SetupStep {
  protected constructor(protected readonly ctx: SetupContext) {}

  abstract readonly label: string;
  /** the step's stable machine key — the feed's `deps_step_*` events carry it
   *  in `data.step`, and the UI maps it to its closed vocabulary */
  abstract readonly key: SetupStepKey;
  abstract run(): Promise<string[]>;
}
