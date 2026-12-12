import 'server-only';

import fs from 'fs';
import path from 'path';

import { workspacePaths } from '../../workspacePaths';

/** The per-flow workspace clone directory (`workspaces/clones/<flowId>`), or null when absent. */
export async function workspaceForFlow(flowId: string): Promise<string | null> {
  const dir = workspacePaths.cloneDir(flowId);
  try {
    const dotGit = path.join(dir, '.git');
    const stat = await fs.promises.lstat(dotGit);
    return stat.isDirectory() ? dir : null;
  } catch {
    return null;
  }
}
