import { describe, expect, it } from 'vitest';
import { GitCommandError } from './gitCommandError';

/** execFile-style error shape (child_process populates code/killed/signal/stderr). */
function execError(props: Record<string, unknown>): Error {
  return Object.assign(new Error('Command failed: git config --get push.autoSetupRemote'), props);
}

describe('GitCommandError.fromExecError', () => {
  it('preserves the numeric exit code (git config --get exit 1 = unset)', () => {
    const err = GitCommandError.fromExecError(
      ['config', '--get', 'push.autoSetupRemote'],
      execError({ code: 1, killed: false, signal: null, stderr: '' })
    );

    expect(err.code).toBe(1);
    expect(err.signal).toBeNull();
    expect(err.killed).toBe(false);
    expect(err.args).toEqual(['config', '--get', 'push.autoSetupRemote']);
  });

  it('preserves a string code (spawn failure)', () => {
    const err = GitCommandError.fromExecError(['status'], execError({ code: 'ENOENT', stderr: '' }));

    expect(err.code).toBe('ENOENT');
    expect(err.signal).toBeNull();
  });

  it('preserves the terminating signal when killed', () => {
    const err = GitCommandError.fromExecError(
      ['fetch'],
      execError({ code: null, killed: true, signal: 'SIGTERM', stderr: 'slow' })
    );

    expect(err.code).toBeNull();
    expect(err.signal).toBe('SIGTERM');
    expect(err.killed).toBe(true);
    expect(err.stderr).toBe('slow');
    expect(err.message).toContain('timed out');
  });

  it('defaults code/signal to null when the source error carries neither', () => {
    const err = GitCommandError.fromExecError(['status'], execError({ stderr: 'boom' }));

    expect(err.code).toBeNull();
    expect(err.signal).toBeNull();
  });
});
