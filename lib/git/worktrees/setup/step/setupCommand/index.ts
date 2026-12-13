import 'server-only';

import { DEFAULT_SETUP_TIMEOUT_MS } from '../../../../depPolicy/constants/index';
import { SetupStep } from '../setupStep';
import type { SetupStepKey } from '../../types/index';
import type { SetupContext } from '../../types/index';
import { runCommand } from '../../utils/runCommand';

/**
 * Per-repo `setup_command` — the explicit escape valve (Orca's scripts.setup
 * analog). Always runs last, for every strategy.
 */
export class SetupCommandStep extends SetupStep {
  readonly label = 'setup command';
  readonly key: SetupStepKey = 'setup_command';
  constructor(
    ctx: SetupContext,
    private readonly command: string
  ) {
    super(ctx);
  }

  async run(): Promise<string[]> {
    this.ctx.emit(`running setup command: ${this.command}`);
    await runCommand(this.command, this.ctx.wt, DEFAULT_SETUP_TIMEOUT_MS, this.ctx.signal);
    return [`ran setup: ${this.command}`];
  }
}
