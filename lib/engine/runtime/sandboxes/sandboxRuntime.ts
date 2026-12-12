import 'server-only';

import { SandboxManager } from './sandboxManager';
import { SandboxSweeper } from './sandboxSweeper';

/** Process pin — see worktreeLifecycle.ts for the rationale (one instance, no module-graph copies). */
export const sandboxManager = new SandboxManager();

/** Process pin for the startup sweeper (same rationale) — it destroys through the pinned manager above. */
export const sandboxSweeper = new SandboxSweeper(sandboxManager);
