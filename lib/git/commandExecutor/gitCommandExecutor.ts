import 'server-only';

import { execFile } from 'child_process';
import { promisify } from 'util';
import { GIT_COMMAND_TIMEOUT_MS, MAX_GIT_BUFFER } from './constants/index';
import { GitCommandError } from './errors/gitCommandError';
import type { GitCommandExecutorOpts } from './types/index';

const execFileAsync = promisify(execFile);

/**
 * Bounded `git` exec: timeouts, buffer cap, and typed errors for callers.
 * All git subprocess I/O in DevFlow goes through this class.
 */
export class GitCommandExecutor {
  constructor(private readonly defaults: GitCommandExecutorOpts = {}) {}

  async run(args: string[], opts: GitCommandExecutorOpts = {}): Promise<{ stdout: string; stderr: string }> {
    try {
      return await execFileAsync('git', args, {
        maxBuffer: opts.maxBuffer ?? this.defaults.maxBuffer ?? MAX_GIT_BUFFER,
        timeout: opts.timeout ?? this.defaults.timeout ?? GIT_COMMAND_TIMEOUT_MS,
        env: opts.env ? ({ ...process.env, ...opts.env } as NodeJS.ProcessEnv) : process.env,
      });
    } catch (e: unknown) {
      throw GitCommandError.fromExecError(args, e, opts.redactSecrets ?? []);
    }
  }
}

/** Shared bounded-git executor (stateless — decision Q9, plain module const). */
export const gitCommandExecutor = new GitCommandExecutor();
