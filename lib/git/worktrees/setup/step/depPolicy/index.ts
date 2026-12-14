import 'server-only';

import type { DepPolicy } from '../../../../depPolicy/types/index';
import { SetupStep } from '../setupStep';
import type { SetupStepKey } from '../../types/index';
import type { SetupContext } from '../../types/index';
import { DepStrategyTable } from './runners/depStrategyTable';

/** The dep-policy step: executes the resolved strategy. */
export class DepPolicyStep extends SetupStep {
  readonly label = 'deps';
  readonly key: SetupStepKey = 'install';
  private readonly table = new DepStrategyTable();
  constructor(
    ctx: SetupContext,
    private readonly policy: DepPolicy
  ) {
    super(ctx);
  }

  async run(): Promise<string[]> {
    return await this.table.run(this.policy, this.ctx.hub, this.ctx.wt, this.ctx.emit, this.ctx.signal);
  }
}
