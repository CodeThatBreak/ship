import 'server-only';

import fs from 'fs';
import path from 'path';
import { SetupStep } from '../setupStep';
import type { SetupStepKey } from '../../types/index';
import type { SetupContext } from '../../types/index';
import { sharedDirPaths } from './utils/sharedDirSpec';

/**
 * Per-repo `shared_dirs` — the ONE sanctioned symlink surface, created BEFORE
 * setup so tools find them ready. Relative links (no absolute-path leaks),
 * never over an existing worktree path (tracked files are never shadowed).
 */
export class SharedDirsStep extends SetupStep {
  readonly label = 'shared dirs';
  readonly key: SetupStepKey = 'shared_dirs';
  constructor(
    ctx: SetupContext,
    private readonly specs: string[]
  ) {
    super(ctx);
  }

  async run(): Promise<string[]> {
    const actions: string[] = [];
    for (const spec of this.specs) {
      const { src, dst, rel } = sharedDirPaths(this.ctx.hub, this.ctx.wt, spec);
      if (!fs.lstatSync(src).isDirectory()) {
        throw new Error('shared_dirs entries must be directories in the hub');
      }
      if (fs.existsSync(dst)) continue; // existing (tracked or prior) — never shadow
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.symlinkSync(path.relative(path.dirname(dst), src), dst, 'dir');
      actions.push(`linked shared dir ${rel} → hub`);
      this.ctx.emit(`linked shared dir ${rel} from the hub`);
    }
    return actions;
  }
}
