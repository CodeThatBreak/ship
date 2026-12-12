import 'server-only';

import fs from 'fs';

/** Whether `target` exists on disk (any type); false on any access error. */
export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.promises.access(target);
    return true;
  } catch {
    return false;
  }
}
