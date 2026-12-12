import 'server-only';

import { execFile } from 'child_process';
import fs from 'fs';
import { promisify } from 'util';
import { MAX_GIT_BUFFER } from '../../../commandExecutor/constants/index';
import { COPY_TIMEOUT_MS } from '../constants/index';

const execFileAsync = promisify(execFile);

/** Directory copy: instant CoW clone when the fs supports it, async copy fallback. */
export const copyDirCoW = async (src: string, dst: string, signal?: AbortSignal): Promise<void> => {
  const flags =
    process.platform === 'darwin' ? ['-cR'] : process.platform === 'linux' ? ['-aR', '--reflink=auto'] : null;
  if (flags) {
    try {
      await execFileAsync('cp', [...flags, src, dst], { timeout: COPY_TIMEOUT_MS, maxBuffer: MAX_GIT_BUFFER });
      return;
    } catch (e: unknown) {
      const killed = typeof e === 'object' && e !== null && (e as { killed?: boolean }).killed;
      if (killed) {
        await fs.promises.rm(dst, { recursive: true, force: true }).catch(() => undefined);
        throw new Error(`directory copy timed out after ${COPY_TIMEOUT_MS}ms`);
      }
      // non-reflink fs or other cp failure — async plain copy below
    }
  }
  // `fs.promises.cp` has no built-in timeout or abort — race it against the
  // caller's signal and drop the partial dir. The losing copy may still write
  // a few files after the cleanup (best-effort; the next run sees the dir as
  // present-or-missing, both handled).
  const copy = fs.promises.cp(src, dst, { recursive: true, dereference: false });
  if (!signal) {
    return await copy;
  }
  const aborted = new Promise<never>((_, reject) => {
    if (signal.aborted) {
      reject(new Error('worktree setup cancelled'));
      return;
    }
    signal.addEventListener('abort', () => reject(new Error('worktree setup cancelled')), { once: true });
  });
  try {
    await Promise.race([copy, aborted]);
  } catch (e: unknown) {
    await fs.promises.rm(dst, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }
};
