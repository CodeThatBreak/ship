import 'server-only';

import type { DepPolicy } from '../../../../../depPolicy/types/index';
import type { DepStrategyTable } from './depStrategyTable';

/**
 * The dependency-setup strategy — polymorphic runners instead of if-chains.
 * `DepPolicyStep` looks the runner up in the strategy table below.
 */
export abstract class DepStrategyRunner {
  constructor(
    protected readonly policy: DepPolicy,
    protected readonly table: DepStrategyTable
  ) {}
  abstract run(hub: string, wt: string, emit: (m: string) => void, signal?: AbortSignal): Promise<string[]>;
}
