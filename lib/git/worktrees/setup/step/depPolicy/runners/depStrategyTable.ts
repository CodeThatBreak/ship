import 'server-only';

import { DepStrategy } from '../../../../../depPolicy/constants/depStrategy';
import type { DepPolicy } from '../../../../../depPolicy/types/index';
import { CloneStrategy } from './cloneStrategy';
import { CommandStrategy } from './commandStrategy';
import { DepStrategyRunner } from './depStrategyRunner';
import { NoneStrategy } from './noneStrategy';

/** The strategy table: strategy name → runner class (extend, don't branch). */
export class DepStrategyTable {
  private readonly runners: Record<DepStrategy, new (policy: DepPolicy, table: DepStrategyTable) => DepStrategyRunner> = {
    [DepStrategy.None]: NoneStrategy,
    [DepStrategy.Command]: CommandStrategy,
    [DepStrategy.Install]: CommandStrategy,
    [DepStrategy.StoreInstall]: CommandStrategy,
    [DepStrategy.Clone]: CloneStrategy,
  };

  /** Execute a policy through its runner (clone fallbacks recurse through here). */
  async run(
    policy: DepPolicy,
    hub: string,
    wt: string,
    emit: (m: string) => void,
    signal?: AbortSignal
  ): Promise<string[]> {
    const Runner = this.runners[policy.strategy];
    if (!Runner) throw new Error(`no runner for dep strategy ${policy.strategy}`);
    return await new Runner(policy, this).run(hub, wt, emit, signal);
  }
}
