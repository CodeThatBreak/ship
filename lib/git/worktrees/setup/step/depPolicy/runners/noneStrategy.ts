import 'server-only';

import { DepStrategyRunner } from './depStrategyRunner';

/** `none`: nothing to materialize. */
export class NoneStrategy extends DepStrategyRunner {
  async run(): Promise<string[]> {
    return this.policy.source === 'no recognized manifest+lockfile'
      ? [] // nothing recognizable — stay silent (non-JS repos don't need a note)
      : ['no dependency setup required'];
  }
}
