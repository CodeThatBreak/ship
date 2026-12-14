import 'server-only';

import fs from 'fs';
import path from 'path';
import { SetupStep } from '../setupStep';
import type { SetupStepKey } from '../../types/index';
import type { SetupContext } from '../../types/index';
import { copyDirCoW } from '../../utils/copyDirCoW';
import { message } from '../../utils/message';

/**
 * Warm-build caches copied from the hub when present. Best-effort by design:
 * a miss or a failed copy never fails setup.
 */
export class CacheCopyStep extends SetupStep {
  readonly label = 'warm caches';
  readonly key: SetupStepKey = 'cache_copy';
  constructor(
    ctx: SetupContext,
    private readonly dirs: string[]
  ) {
    super(ctx);
  }

  async run(): Promise<string[]> {
    const actions: string[] = [];
    for (const dir of this.dirs) {
      const src = path.join(this.ctx.hub, dir);
      const dst = path.join(this.ctx.wt, dir);
      if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
      try {
        await copyDirCoW(src, dst, this.ctx.signal);
        actions.push(`copied cache ${dir} from the hub`);
        this.ctx.emit(`copied cache ${dir} from the hub`);
      } catch (e: unknown) {
        this.ctx.emit(`cache ${dir} not copied: ${message(e)}`);
      }
    }
    return actions;
  }
}
