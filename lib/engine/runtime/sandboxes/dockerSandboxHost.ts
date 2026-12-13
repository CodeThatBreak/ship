import 'server-only';

import { SandboxError } from '../../errors/sandboxError';
import { headLines } from '../../nodes/kinds/script/utils/exec';
import type { SandboxHost } from '../../ports/sandboxHost';
import { SANDBOX_EXEC_MAX_TIMEOUT_MS, SANDBOX_PIDS_LIMIT, SANDBOX_TIMEOUT_MS_DEFAULT } from './constants/sandboxLimits';
import { SANDBOX_PHASE } from './constants/sandboxVocabulary';
import type { ExecResult, SandboxHandle, SandboxProgress, SandboxSpec } from './types/sandboxTypes';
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
 *
 * Provisioning phases (the manager's step tracker): the image is pulled with
 * an explicit `docker pull` (a cold first pull is its own measurable step),
 * dependency install runs as a ONE-SHOT container of its own (`docker run
 * --rm` — a real exit code, captured output and a precise duration, with no
 * signaling files or log parsing), and the app container then starts detached
 * with the run command shell-wrapped (`sh -lc`) as its main process (its
 * output stays in `docker logs` for the log drawer). Phase boundaries are
 * reported through the awaited `progress` hook.
 */
export class DockerSandboxHost implements SandboxHost {
  constructor(private readonly docker: typeof runDocker = runDocker) {}

  async create(spec: SandboxSpec, containerName: string, progress?: SandboxProgress): Promise<SandboxHandle> {
    const networkName = `${containerName}-net`;
    const network = await this.docker(['network', 'create', networkName], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS });
    if (network.exitCode !== 0) {
      throw new SandboxError('create_failed', headLines(network.stderr));
    }

    // the image pull is its own phase — explicit so a cold first pull (which
    // can take minutes) is measurable instead of hiding inside `docker run`
    await progress?.(SANDBOX_PHASE.PULL);
    const pull = await this.docker(['pull', spec.image], { timeoutMs: SANDBOX_TIMEOUT_MS_DEFAULT });
    if (pull.exitCode !== 0) {
      // no container exists yet — best-effort network teardown, then fail loudly
      await this.destroy(containerName);
      throw new SandboxError('create_failed', headLines(pull.stderr));
    }

    // dependency install is its own one-shot container: a real exit code,
    // captured output and a precise duration — the app container starts only
    // after install succeeded, with the run command as its main process
    if (spec.installCommand !== null) {
      await progress?.(SANDBOX_PHASE.INSTALL);
      const install = await this.docker(this.installArgs(spec, `${containerName}-install`), {
        timeoutMs: SANDBOX_TIMEOUT_MS_DEFAULT,
      });
      if (install.exitCode !== 0) {
        // --rm already reaped the install container — best-effort network
        // teardown, then fail loudly with the captured output
        await this.destroy(containerName);
        throw new SandboxError('create_failed', headLines(install.stdout + '\n' + install.stderr));
      }
    }

    await progress?.(SANDBOX_PHASE.CREATE);
    const run = await this.docker(this.appRunArgs(spec, containerName, networkName), {
      timeoutMs: SANDBOX_TIMEOUT_MS_DEFAULT,
    });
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

  /** The one-shot install container's argv — same mount, limits and env as the
   *  app container, but no network/publish (nothing listens during install). */
  private installArgs(spec: SandboxSpec, installName: string): string[] {
    const args = [
      'run',
      '--rm',
      '--name',
      installName,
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
    ];
    for (const [key, value] of Object.entries(spec.env)) {
      args.push('-e', `${key}=${value}`);
    }
    args.push(spec.image);
    // The config author owns these strings — the same trust level as the
    // script node; nothing else is ever shell-interpolated into this string.
    args.push('sh', '-lc', spec.installCommand?.join(' ') ?? '');
    return args;
  }

  /** The detached app container's argv: the run command as the main process,
   *  shell-wrapped exactly like the install container — config authors write
   *  shell strings (`cd app && yarn dev`), and raw argv would exec `cd` as an
   *  executable, exiting the container before any port could be published. */
  private appRunArgs(spec: SandboxSpec, containerName: string, networkName: string): string[] {
    const args = [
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
      args.push('-e', `${key}=${value}`);
    }
    // The config author owns these strings — the same trust level as the
    // script node and the install container; nothing else is ever
    // shell-interpolated into this string. `-w /workspace` keeps relative
    // paths (e.g. `cd packages/docs`) meaningful inside the shell.
    args.push(spec.image, 'sh', '-lc', spec.runCommand.join(' '));
    return args;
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

  /** Restart the container — a non-zero exit (incl. a CLI timeout, which the
   *  docker layer maps to exitCode 1) throws loudly (T15): silently continuing
   *  would let the fix loop's health wait pass against the un-restarted app. */
  async restart(containerName: string): Promise<void> {
    const res = await this.docker(['restart', containerName], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS });
    if (res.exitCode !== 0) {
      throw new SandboxError(
        'restart_failed',
        headLines(res.stderr) || `docker restart ${containerName} exited ${res.exitCode}`
      );
    }
  }

  async destroy(containerName: string): Promise<void> {
    await this.docker(['rm', '-f', containerName], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS }).catch(() => undefined);
    await this.docker(['network', 'rm', `${containerName}-net`], { timeoutMs: SANDBOX_EXEC_MAX_TIMEOUT_MS }).catch(
      () => undefined
    );
  }
}
