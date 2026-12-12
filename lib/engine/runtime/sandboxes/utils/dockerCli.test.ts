import { beforeEach, describe, expect, it, vi } from 'vitest';

// The execa-mocking approach copied from scriptNode.env.test.ts: a hoisted
// vi.fn() provided through vi.mock('execa'), with the module under test
// imported dynamically afterwards so the mock is in place for runDocker's
// internal (dynamic) import of execa.
const execaMock = vi.hoisted(() => vi.fn());

vi.mock('execa', () => ({ execa: execaMock }));

const { runDocker } = await import('./dockerCli');

describe('runDocker', () => {
  beforeEach(() => {
    execaMock.mockReset();
  });

  it('throws SandboxError unavailable when the docker binary is missing (ENOENT)', async () => {
    execaMock.mockRejectedValueOnce(Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' }));

    await expect(runDocker(['ps'], { timeoutMs: 1_000 })).rejects.toMatchObject({
      name: 'SandboxError',
      code: 'unavailable',
      message: 'docker CLI not found. Install Docker to run sandbox nodes',
    });
  });

  it('maps an execa commandNotFound rejection to the same unavailable error', async () => {
    execaMock.mockRejectedValueOnce(new Error('Command not found: docker'));

    await expect(runDocker(['ps'], { timeoutMs: 1_000 })).rejects.toMatchObject({
      name: 'SandboxError',
      code: 'unavailable',
    });
  });

  it('returns trimmed stdout/stderr on success and mirrors the reference exec options', async () => {
    execaMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: 'container-id\n',
      stderr: 'warning\n',
      timedOut: false,
      failed: false,
    });

    const res = await runDocker(['run', '-d', 'node:22'], { timeoutMs: 5_000 });

    expect(res).toEqual({
      exitCode: 0,
      stdout: 'container-id',
      stderr: 'warning',
      timedOut: false,
      durationMs: expect.any(Number),
    });
    expect(execaMock).toHaveBeenCalledTimes(1);
    expect(execaMock).toHaveBeenCalledWith(
      'docker',
      ['run', '-d', 'node:22'],
      expect.objectContaining({ timeout: 5_000, killSignal: 'SIGKILL', reject: false })
    );
  });

  it('does not throw on a non-zero exit — the caller decides', async () => {
    execaMock.mockResolvedValueOnce({
      exitCode: 125,
      stdout: '',
      stderr: 'docker: bad flag\n',
      timedOut: false,
      failed: true,
    });

    const res = await runDocker(['ps'], { timeoutMs: 1_000 });

    expect(res.exitCode).toBe(125);
    expect(res.stderr).toBe('docker: bad flag');
  });

  it('reports timedOut with a mapped exit code when the timeout kills the process', async () => {
    execaMock.mockResolvedValueOnce({
      exitCode: null,
      stdout: '',
      stderr: '',
      timedOut: true,
      failed: true,
    });

    const res = await runDocker(['logs', 'sbx'], { timeoutMs: 10 });

    expect(res.timedOut).toBe(true);
    expect(res.exitCode).toBe(1);
  });
});
