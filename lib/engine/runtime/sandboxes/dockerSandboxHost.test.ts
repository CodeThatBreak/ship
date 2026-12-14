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
      const { host, calls } = makeHost([() => ok(), () => ok(), () => ok('abc123'), () => ok('127.0.0.1:32768')]);

      const handle = await host.create(makeSpec(), 'sbx');

      expect(handle).toEqual({ containerName: 'sbx', baseUrl: 'http://127.0.0.1:32768' });

      // no install step: network → pull → app run → port
      expect(calls).toHaveLength(4);
      expect(calls[0].args).toEqual(['network', 'create', 'sbx-net']);
      // the pull is its own explicit step — a cold first pull is measurable
      expect(calls[1].args).toEqual(['pull', 'node:22']);
      expect(calls[2].args).toEqual([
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
        'node:22',
        'sh',
        '-lc',
        'npm run dev',
      ]);
      expect(calls[3].args).toEqual(['port', 'sbx', '3000/tcp']);
    });

    it('runs dependency install as its own one-shot container before the app container', async () => {
      const { host, calls } = makeHost([
        () => ok(),
        () => ok(),
        () => ok('added 312 packages'),
        () => ok('abc123'),
        () => ok('127.0.0.1:32768'),
      ]);

      const handle = await host.create(makeSpec({ installCommand: ['npm', 'ci'] }), 'sbx');

      expect(handle).toEqual({ containerName: 'sbx', baseUrl: 'http://127.0.0.1:32768' });

      expect(calls).toHaveLength(5);
      // the install container: foreground one-shot, same mount/limits/env,
      // real exit code — no network or port publish (nothing listens yet)
      expect(calls[2].args).toEqual([
        'run',
        '--rm',
        '--name',
        'sbx-install',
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
        'node:22',
        'sh',
        '-lc',
        'npm ci',
      ]);
      // the app container starts detached with the run command as its main
      // process, shell-wrapped exactly like the install container (its output
      // stays in docker logs for the drawer)
      expect(calls[3].args).toEqual([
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
        'node:22',
        'sh',
        '-lc',
        'npm run dev',
      ]);
    });

    it('reports the pull → install → create phase boundaries through the awaited progress hook', async () => {
      const { host } = makeHost([() => ok(), () => ok(), () => ok(), () => ok('abc123'), () => ok('127.0.0.1:49153')]);
      const phases: string[] = [];
      let awaiting = false;

      await host.create(makeSpec({ installCommand: ['npm', 'ci'] }), 'sbx', async (phase) => {
        // the host must await the hook — ordering here proves it
        if (awaiting) throw new Error('progress calls overlapped');
        awaiting = true;
        phases.push(phase);
        awaiting = false;
      });

      expect(phases).toEqual(['pull', 'install', 'create']);
    });

    it('skips the install phase when installCommand is null', async () => {
      const { host } = makeHost([() => ok(), () => ok(), () => ok('abc123'), () => ok('127.0.0.1:49153')]);
      const phases: string[] = [];

      await host.create(makeSpec(), 'sbx', async (phase) => {
        phases.push(phase);
      });

      expect(phases).toEqual(['pull', 'create']);
    });

    it('returns a null baseUrl when docker port prints no mapping', async () => {
      const { host } = makeHost([() => ok(), () => ok(), () => ok('abc123'), () => ok('')]);

      const handle = await host.create(makeSpec(), 'sbx');

      expect(handle).toEqual({ containerName: 'sbx', baseUrl: null });
    });

    it('destroys best-effort and throws create_failed when docker pull fails', async () => {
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

      // no container exists yet — the network teardown still runs
      expect(calls).toHaveLength(4);
      expect(calls[2].args).toEqual(['rm', '-f', 'sbx']);
      expect(calls[3].args).toEqual(['network', 'rm', 'sbx-net']);
    });

    it('destroys best-effort and throws create_failed (with the captured output) when install fails', async () => {
      const { host, calls } = makeHost([
        () => ok(),
        () => ok(),
        () => ({ exitCode: 1, stdout: 'npm error missing script\n', stderr: '', timedOut: false, durationMs: 5 }),
        () => ok(),
        () => ok(),
      ]);

      await expect(host.create(makeSpec({ installCommand: ['npm', 'ci'] }), 'sbx')).rejects.toMatchObject({
        name: 'SandboxError',
        code: 'create_failed',
        message: expect.stringContaining('npm error missing script'),
      });

      // --rm already reaped the install container — the network teardown runs
      expect(calls).toHaveLength(5);
      expect(calls[3].args).toEqual(['rm', '-f', 'sbx']);
      expect(calls[4].args).toEqual(['network', 'rm', 'sbx-net']);
    });

    it('destroys best-effort and throws create_failed when the app container run fails', async () => {
      const { host, calls } = makeHost([
        () => ok(),
        () => ok(),
        () => fail('docker: boom\nsecond line\n'),
        () => ok(),
        () => ok(),
      ]);

      await expect(host.create(makeSpec(), 'sbx')).rejects.toMatchObject({
        name: 'SandboxError',
        code: 'create_failed',
        message: expect.stringContaining('docker: boom'),
      });

      expect(calls).toHaveLength(5);
      expect(calls[3].args).toEqual(['rm', '-f', 'sbx']);
      expect(calls[4].args).toEqual(['network', 'rm', 'sbx-net']);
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

  it('T15: restart throws a typed restart_failed SandboxError when docker restart exits non-zero', async () => {
    const { host, calls } = makeHost([() => fail('Error response from daemon: container is not running\nsecond line\n')]);

    await expect(host.restart('sbx')).rejects.toMatchObject({
      name: 'SandboxError',
      code: 'restart_failed',
      message: expect.stringContaining('container is not running'),
    });

    expect(calls[0].args).toEqual(['restart', 'sbx']);
  });

  it('T15: restart throws restart_failed when the docker restart call times out', async () => {
    const { host } = makeHost([() => ({ exitCode: 1, stdout: '', stderr: '', timedOut: true, durationMs: 120_000 })]);

    await expect(host.restart('sbx')).rejects.toMatchObject({ name: 'SandboxError', code: 'restart_failed' });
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
