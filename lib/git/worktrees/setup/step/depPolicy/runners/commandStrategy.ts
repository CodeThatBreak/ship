import 'server-only';

import { runCommand } from '../../../utils/runCommand';
import { DepStrategyRunner } from './depStrategyRunner';

/** `command` / `install` / `store-install`: one shell command in the worktree. */
export class CommandStrategy extends DepStrategyRunner {
  async run(_hub: string, wt: string, emit: (m: string) => void, signal?: AbortSignal): Promise<string[]> {
    if (!this.policy.command) throw new Error(`${this.policy.strategy} policy without a command`);
    emit(`running: ${this.policy.command}`);
    await runCommand(this.policy.command, wt, this.policy.timeoutMs, signal);
    return [`ran: ${this.policy.command}`];
  }
}
