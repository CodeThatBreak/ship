import 'server-only';

import fs from 'fs';
import path from 'path';
import { depPolicies } from '../../../../depPolicy/depPolicyResolver';
import { SetupStep } from '../setupStep';
import type { SetupStepKey } from '../../types/index';
import type { SetupContext } from '../../types/index';

/**
 * Untracked-config sync — copy, never symlink (agents must not be able to
 * mutate real hub files through a link). copyFileSync dereferences, so even a
 * hub-side .env symlink lands as plain content.
 */
export class ConfigSyncStep extends SetupStep {
  readonly label = 'config sync';
  readonly key: SetupStepKey = 'config_sync';
  constructor(
    ctx: SetupContext,
    private readonly globs: string[]
  ) {
    super(ctx);
  }

  async run(): Promise<string[]> {
    const copied: string[] = [];
    for (const rel of depPolicies.expandSyncPaths(this.ctx.hub, this.globs)) {
      const src = path.join(this.ctx.hub, rel);
      const dst = path.join(this.ctx.wt, rel);
      if (fs.existsSync(dst)) continue; // never clobber checked-out tracked files
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (fs.lstatSync(src).isDirectory()) {
        fs.cpSync(src, dst, { recursive: true, dereference: true });
      } else {
        fs.copyFileSync(src, dst);
      }
      copied.push(rel);
    }
    if (copied.length) {
      this.ctx.emit(`synced ${copied.length} untracked config path(s) from the hub`);
    }
    return copied.length ? [`synced config: ${copied.join(', ')}`] : [];
  }
}
