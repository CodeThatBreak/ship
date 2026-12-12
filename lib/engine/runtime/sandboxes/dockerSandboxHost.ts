import 'server-only';

import { SandboxError } from '../../errors/sandboxError';
import { headLines } from '../../nodes/kinds/script/utils/exec';
import type { SandboxHost } from '../../ports/sandboxHost';
import { SANDBOX_EXEC_MAX_TIMEOUT_MS, SANDBOX_PIDS_LIMIT, SANDBOX_TIMEOUT_MS_DEFAULT } from './constants/sandboxLimits';
import type { ExecResult, SandboxHandle, SandboxSpec } from './types/sandboxTypes';
import { runDocker } from './utils/dockerCli';

/**
 * Docker-backed `SandboxHost` — today's only sandbox provider. Builds every
 * docker argument (as argv arrays, never a shell string) and delegates the
 * actual exec to the injected `runDocker`.
 *
 * Security contract (relied on by review, enforced here):
 * - NEVER mounts the docker socket. The only bind-mount is `spec.worktreeDir`
 *   at `/workspace` (rw, `-w /workspace`).
 * - Ports are published on 127.0.0.1 only (`-p 127.0.0.1::<containerPort>` —
 *   the empty host port lets docker assign). Never on another interface.
 * - Resource limits on every run: `--cpus`, `--memory`, `--pids-limit`
 *   (SANDBOX_PIDS_LIMIT) and `--init`.
 * - One docker network per sandbox: `<containerName>-net`, created before the
 *   run and removed on destroy.
 * - No secrets in env: `spec.env` is the caller's allowlisted set; capability
 *   tokens never reach this layer.
 */
export class DockerSandboxHost implements SandboxHost {
  constructor(private readonly docker: typeof runDocker = runDocker) {}

  async create(spec: SandboxSpec, containerName: string): Promise<SandboxHandle> {
    const networkName = `${containerName}-net`;
    const network = await this.docker(['network', 'create', networkName], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS });
    if (network.exitCode !== 0) {
      throw new SandboxError('create_failed', headLines(network.stderr));
    }

    const runArgs = [
      'run',
      '-d',
      '--name',
      containerName,
      '--network',
      networkName,
      '--init',
      '--cpus',
      String(spec.cpus),
      '--memory',
      `${spec.memoryMb}m`,
      '--pids-limit',
      String(SANDBOX_PIDS_LIMIT),
      '-v',
      `${spec.worktreeDir}:/workspace`,
      '-w',
      '/workspace',
      '-p',
      `127.0.0.1::${spec.containerPort}`,
    ];
    for (const [key, value] of Object.entries(spec.env)) {
      runArgs.push('-e', `${key}=${value}`);
    }
    runArgs.push(spec.image);
    if (spec.installCommand !== null) {
      // The config author owns these strings — the same trust level as the
      // script node; nothing else is ever shell-interpolated into this string.
      runArgs.push('sh', '-lc', `${spec.installCommand.join(' ')} && ${spec.runCommand.join(' ')}`);
    } else {
      runArgs.push(...spec.runCommand);
    }
    const run = await this.docker(runArgs, { timeoutMs: SANDBOX_TIMEOUT_MS_DEFAULT });
    if (run.exitCode !== 0) {
      await this.destroy(containerName);
      throw new SandboxError('create_failed', headLines(run.stderr));
    }

    const port = await this.docker(['port', containerName, `${spec.containerPort}/tcp`], {
      timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS,
    });
    const firstLine = port.stdout.split('\n')[0]?.trim() ?? '';
    return { containerName, baseUrl: firstLine === '' ? null : `http://${firstLine}` };
  }

  async status(containerName: string): Promise<'running' | 'exited' | 'missing'> {
    const res = await this.docker(['inspect', '-f', '{{.State.Status}}', containerName], {
      timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS,
    });
    if (res.exitCode !== 0) {
      if (res.stderr.includes('No such object')) {
        return 'missing';
      }
      throw new SandboxError('unavailable', headLines(res.stderr));
    }
    return res.stdout === 'running' ? 'running' : 'exited';
  }

  async exec(
    containerName: string,
    command: string[],
    opts?: { timeoutMs?: number; env?: Record<string, string> }
  ): Promise<ExecResult> {
    const args = ['exec', '-w', '/workspace'];
    if (opts?.env) {
      for (const [key, value] of Object.entries(opts.env)) {
        args.push('-e', `${key}=${value}`);
      }
    }
    args.push(containerName, ...command);
    return this.docker(args, { timeoutMs: opts?.timeoutMs ?? SANDBOX_EXEC_MAX_TIMEOUT_MS });
  }

  async logs(containerName: string, tail: number): Promise<string> {
    const res = await this.docker(['logs', '--tail', String(tail), containerName], {
      timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS,
    });
    return res.stdout;
  }

  async restart(containerName: string): Promise<void> {
    await this.docker(['restart', containerName], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS });
  }

  async destroy(containerName: string): Promise<void> {
    await this.docker(['rm', '-f', containerName], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS }).catch(() => undefined);
    await this.docker(['network', 'rm', `${containerName}-net`], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS }).catch(
      () => undefined
    );
  }
}
