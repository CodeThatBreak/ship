import { describe, expect, it, vi } from 'vitest';

import { SANDBOX_EXEC_MAX_TIMEOUT_MS, SANDBOX_PIDS_LIMIT } from './constants/sandboxLimits';
import { DockerSandboxHost } from './dockerSandboxHost';
import type { SandboxSpec } from './types/sandboxTypes';

interface FakeDockerCall {
  args: string[];
  timeoutMs: number;
}

interface FakeDockerResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number | null;
}

const ok = (stdout = ''): FakeDockerResult => ({ exitCode: 0, stdout, stderr: '', timedOut: false, durationMs: 1 });

const fail = (stderr: string): FakeDockerResult => ({ exitCode: 1, stdout: '', stderr, timedOut: false, durationMs: 1 });

const makeSpec = (overrides: Partial<SandboxSpec> = {}): SandboxSpec => ({
  image: 'node:22',
  worktreeDir: '/tmp/devflow-wt',
  containerPort: 3000,
  runCommand: ['npm', 'run', 'dev'],
  installCommand: null,
  env: {},
  cpus: 2,
  memoryMb: 2048,
  ...overrides,
});

/** A fake runDocker: records every (args, timeoutMs) call and answers from a
 *  scripted per-call queue (in call order). A scripted handler may throw to
 *  simulate a rejected docker call. */
const makeHost = (scripted: Array<() => FakeDockerResult>) => {
  const calls: FakeDockerCall[] = [];
  const docker = vi.fn(async (args: string[], opts: { timeoutMs: number }): Promise<FakeDockerResult> => {
    calls.push({ args: [...args], timeoutMs: opts.timeoutMs });
    const next = scripted.shift();
    if (!next) {
      throw new Error(`unexpected docker call: ${args.join(' ')}`);
    }
    return next();
  });
  return { host: new DockerSandboxHost(docker), calls };
};

describe('DockerSandboxHost', () => {
  describe('create', () => {
    it('creates the network, wires limits, bind-mount, loopback port publish, and parses the baseUrl', async () => {
      const { host, calls } = makeHost([() => ok(), () => ok('abc123'), () => ok('127.0.0.1:32768')]);

      const handle = await host.create(
        makeSpec({ installCommand: ['npm', 'ci'], env: { NODE_ENV: 'test' } }),
        'sbx'
      );

      expect(handle).toEqual({ containerName: 'sbx', baseUrl: 'http://127.0.0.1:32768' });

      expect(calls).toHaveLength(3);
      expect(calls[0].args).toEqual(['network', 'create', 'sbx-net']);
      expect(calls[2].args).toEqual(['port', 'sbx', '3000/tcp']);
      expect(calls[1].args).toEqual([
        'run',
        '-d',
        '--name',
        'sbx',
        '--network',
        'sbx-net',
        '--init',
        '--cpus',
        '2',
        '--memory',
        '2048m',
        '--pids-limit',
        String(SANDBOX_PIDS_LIMIT),
        '-v',
        '/tmp/devflow-wt:/workspace',
        '-w',
        '/workspace',
        '-p',
        '127.0.0.1::3000',
        '-e',
        'NODE_ENV=test',
        'node:22',
        'sh',
        '-lc',
        'npm ci && npm run dev',
      ]);
    });

    it('passes the runCommand argv directly when installCommand is null', async () => {
      const { host, calls } = makeHost([() => ok(), () => ok('abc123'), () => ok('127.0.0.1:49153')]);

      await host.create(makeSpec(), 'sbx');

      expect(calls).toHaveLength(3);
      const runArgs = calls[1].args;
      expect(runArgs.slice(-4)).toEqual(['node:22', 'npm', 'run', 'dev']);
      expect(runArgs).not.toContain('sh');
    });

    it('returns a null baseUrl when docker port prints no mapping', async () => {
      const { host } = makeHost([() => ok(), () => ok('abc123'), () => ok('')]);

      const handle = await host.create(makeSpec(), 'sbx');

      expect(handle).toEqual({ containerName: 'sbx', baseUrl: null });
    });

    it('destroys best-effort and throws create_failed when docker run fails', async () => {
      const { host, calls } = makeHost([
        () => ok(),
        () => fail('docker: image not found\nsecond line\n'),
        () => ok(),
        () => ok(),
      ]);

      await expect(host.create(makeSpec(), 'sbx')).rejects.toMatchObject({
        name: 'SandboxError',
        code: 'create_failed',
        message: expect.stringContaining('docker: image not found'),
      });

      expect(calls).toHaveLength(4);
      expect(calls[2].args).toEqual(['rm', '-f', 'sbx']);
      expect(calls[3].args).toEqual(['network', 'rm', 'sbx-net']);
    });
  });

  describe('status', () => {
    it('inspects the container state and maps running', async () => {
      const { host, calls } = makeHost([() => ok('running')]);

      await expect(host.status('sbx')).resolves.toBe('running');

      expect(calls).toHaveLength(1);
      expect(calls[0].args).toEqual(['inspect', '-f', '{{.State.Status}}', 'sbx']);
    });

    it('maps any state other than running to exited', async () => {
      const { host } = makeHost([() => ok('exited')]);

      await expect(host.status('sbx')).resolves.toBe('exited');
    });

    it('maps a No such object stderr on a failed inspect to missing', async () => {
      const { host } = makeHost([() => fail('Error: No such object: sbx')]);

      await expect(host.status('sbx')).resolves.toBe('missing');
    });
  });

  describe('exec', () => {
    it('passes -w /workspace, env entries, and the default timeout', async () => {
      const { host, calls } = makeHost([() => ok('done')]);

      const result = await host.exec('sbx', ['npm', 'test'], { env: { DEVFLOW_INPUT: '{}' } });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe('done');
      expect(calls).toHaveLength(1);
      expect(calls[0].args).toEqual(['exec', '-w', '/workspace', '-e', 'DEVFLOW_INPUT={}', 'sbx', 'npm', 'test']);
      expect(calls[0].timeoutMs).toBe(SANDBOX_EXEC_MAX_TIMEOUT_MS);
    });

    it('honors an explicit timeout and returns a non-zero result without throwing', async () => {
      const { host, calls } = makeHost([() => ({ exitCode: 3, stdout: 'out', stderr: 'err', timedOut: false, durationMs: 5 })]);

      const result = await host.exec('sbx', ['false'], { timeoutMs: 2_000 });

      expect(calls[0].timeoutMs).toBe(2_000);
      expect(result).toEqual({ exitCode: 3, stdout: 'out', stderr: 'err', timedOut: false, durationMs: 5 });
    });
  });

  it('logs tails the container and returns stdout', async () => {
    const { host, calls } = makeHost([() => ok('log line 1\nlog line 2')]);

    await expect(host.logs('sbx', 100)).resolves.toBe('log line 1\nlog line 2');

    expect(calls[0].args).toEqual(['logs', '--tail', '100', 'sbx']);
  });

  it('restart issues docker restart', async () => {
    const { host, calls } = makeHost([() => ok()]);

    await host.restart('sbx');

    expect(calls[0].args).toEqual(['restart', 'sbx']);
  });

  it('destroy never throws even when both teardown calls reject', async () => {
    const boom = (): FakeDockerResult => {
      throw new Error('docker daemon down');
    };
    const { host, calls } = makeHost([boom, boom]);

    await expect(host.destroy('sbx')).resolves.toBeUndefined();

    expect(calls).toHaveLength(2);
    expect(calls[0].args).toEqual(['rm', '-f', 'sbx']);
    expect(calls[1].args).toEqual(['network', 'rm', 'sbx-net']);
  });
});
