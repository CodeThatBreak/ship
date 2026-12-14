import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { runCommand } from './runCommand';

/**
 * A setup command that traps (ignores) SIGTERM: only the SIGKILL escalation
 * after the grace period can stop it. POSIX-only — the process-group kill
 * (`kill(-pid)`) is a no-op for groups on win32.
 */
const COMMAND_TIMEOUT_MS = 300;
const KILL_GRACE_MS = 200;
const TRAPPING_COMMAND = `trap '' TERM; echo $$ > child.pid; while :; do sleep 1; done`;

async function waitForPidFile(pidFile: string): Promise<number> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(pidFile)) {
      const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
      if (Number.isInteger(pid) && pid > 0) return pid;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${pidFile}`);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForDeath(pid: number): Promise<boolean> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return !isAlive(pid);
}

/** Best-effort cleanup so a failed assertion never leaks the trapping child. */
function killLeftover(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

describe.skipIf(process.platform === 'win32')('runCommand SIGKILL escalation (T29)', () => {
  it('kills a SIGTERM-trapping command on timeout (SIGTERM, then SIGKILL after grace)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-runcommand-kill-'));
    let pid: number | undefined;
    try {
      const run = runCommand(TRAPPING_COMMAND, dir, COMMAND_TIMEOUT_MS, undefined, KILL_GRACE_MS);
      pid = await waitForPidFile(path.join(dir, 'child.pid'));

      await expect(run).rejects.toThrow(/timed out/);
      await expect(waitForDeath(pid)).resolves.toBe(true);
    } finally {
      killLeftover(pid);
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  }, 15_000);

  it('kills a SIGTERM-trapping command on abort (SIGTERM, then SIGKILL after grace)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-runcommand-abort-'));
    let pid: number | undefined;
    try {
      const controller = new AbortController();
      const run = runCommand(TRAPPING_COMMAND, dir, 60_000, controller.signal, KILL_GRACE_MS);
      pid = await waitForPidFile(path.join(dir, 'child.pid'));

      controller.abort();

      await expect(run).rejects.toThrow(/cancelled/);
      await expect(waitForDeath(pid)).resolves.toBe(true);
    } finally {
      killLeftover(pid);
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  }, 15_000);
});
