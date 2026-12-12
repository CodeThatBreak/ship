import 'server-only';

import { SandboxManager } from './sandboxManager';

/** Process pin — see worktreeLifecycle.ts for the rationale (one instance, no module-graph copies). */
export const sandboxManager = new SandboxManager();
