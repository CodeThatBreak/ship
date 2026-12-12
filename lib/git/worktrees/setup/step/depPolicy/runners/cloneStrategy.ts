import 'server-only';

import fs from 'fs';
import path from 'path';
import { depPolicies } from '../../../../../depPolicy/depPolicyResolver';
import { copyDirCoW } from '../../../utils/copyDirCoW';
import { DepStrategyRunner } from './depStrategyRunner';

/**
 * `clone`: copy dep dirs hub → worktree (instant CoW when the fs allows). The
 * gate is proven HERE, not assumed: hub dep dirs must exist and hub/worktree
 * lockfile hashes must match — a stale copy would ship unshippable resolution,
 * so the recorded frozen-install fallback is the honest path.
 */
export class CloneStrategy extends DepStrategyRunner {
  async run(hub: string, wt: string, emit: (m: string) => void, signal?: AbortSignal): Promise<string[]> {
    const gate = this.gate(hub, wt);
    if (!gate.usable) {
      if (!this.policy.fallback) {
        throw new Error(`${gate.reason} and no fallback configured`);
      }
      emit(`${gate.reason}. Falling back to: ${this.policy.fallback.command ?? this.policy.fallback.strategy}`);
      return await this.table.run(this.policy.fallback, hub, wt, emit, signal);
    }
    const actions: string[] = [];
    for (const dir of this.policy.depDirs ?? []) {
      const dst = path.join(wt, dir);
      if (fs.existsSync(dst)) {
        actions.push(`${dir} already present in the worktree`);
        continue;
      }
      emit(`copying ${dir} from the hub`);
      await copyDirCoW(path.join(hub, dir), dst, signal);
      actions.push(`copied ${dir} from the hub`);
    }
    return actions;
  }

  private gate(hub: string, wt: string): { usable: boolean; reason: string } {
    for (const dir of this.policy.depDirs ?? []) {
      if (!fs.existsSync(path.join(hub, dir))) {
        return { usable: false, reason: `hub has no ${dir}` };
      }
    }
    const lockfile = this.policy.lockfile;
    if (!lockfile) return { usable: true, reason: '' };
    const hubHash = depPolicies.hashFile(path.join(hub, lockfile));
    const wtHash = depPolicies.hashFile(path.join(wt, lockfile));
    if (!hubHash) return { usable: false, reason: `hub ${lockfile} unreadable` };
    if (!wtHash) return { usable: false, reason: `worktree ${lockfile} missing` };
    return hubHash !== wtHash
      ? { usable: false, reason: `hub and worktree ${lockfile} differ` }
      : { usable: true, reason: '' };
  }
}
