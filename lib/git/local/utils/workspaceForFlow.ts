import 'server-only';

import fs from 'fs';
import path from 'path';

import { workspacePaths } from '../../workspacePaths';

/** The per-flow workspace clone directory (`workspaces/clones/<flowId>`), or null when absent. */
export function workspaceForFlow(flowId: string): string | null {
  const dir = workspacePaths.cloneDir(flowId);
  try {
    const dotGit = path.join(dir, '.git');
    if (!fs.existsSync(dotGit)) return null;
    return fs.lstatSync(dotGit).isDirectory() ? dir : null;
  } catch {
    return null;
  }
}
