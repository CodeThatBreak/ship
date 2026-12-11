import 'server-only';

import fs from 'fs';
import path from 'path';
import { DEFAULT_SETUP_TIMEOUT_MS } from '../constants';
import { DepStrategy } from '../constants/depStrategy';
import type { DepPolicy } from '../types';
import { EcosystemRule } from './ecosystemRule';

/**
 * Node rule: one row per lockfile. Produces a clone policy with the
 * frozen-install fallback; the executor verifies clone usability at
 * runtime (hub dep dirs present, hub/worktree lockfile hashes equal)
 * and falls back otherwise.
 */
export class NodeRule extends EcosystemRule {
  readonly name = 'node';

  /** One row per package manager: lockfile + reproducible frozen install. */
  private static readonly LOCKFILES: { pm: string; lockfile: string; frozenInstall: (hubPath: string) => string }[] = [
    { pm: 'pnpm', lockfile: 'pnpm-lock.yaml', frozenInstall: () => 'pnpm install --frozen-lockfile' },
    { pm: 'npm', lockfile: 'package-lock.json', frozenInstall: () => 'npm ci' },
    {
      pm: 'yarn',
      lockfile: 'yarn.lock',
      frozenInstall: hubPath =>
        fs.existsSync(path.join(hubPath, '.yarnrc.yml'))
          ? 'yarn install --immutable'
          : 'yarn install --frozen-lockfile',
    },
    { pm: 'bun', lockfile: 'bun.lock', frozenInstall: () => 'bun install --frozen-lockfile' },
    { pm: 'bun', lockfile: 'bun.lockb', frozenInstall: () => 'bun install --frozen-lockfile' },
  ];

  applies(hubPath: string): boolean {
    return this.exists(hubPath, 'package.json');
  }

  policy(hubPath: string): DepPolicy {
    const row = NodeRule.LOCKFILES.find(r => this.exists(hubPath, r.lockfile));
    if (!row) {
      // No lockfile → no reproducible frozen install; the agent self-repairs.
      return { strategy: DepStrategy.None, source: 'node:manifest-without-lockfile' };
    }
    return {
      strategy: DepStrategy.Clone,
      depDirs: ['node_modules'],
      lockfile: row.lockfile,
      fallback: {
        strategy: DepStrategy.Install,
        command: row.frozenInstall(hubPath),
        timeoutMs: DEFAULT_SETUP_TIMEOUT_MS,
        source: `node:${row.pm}:frozen-install`,
      },
      timeoutMs: DEFAULT_SETUP_TIMEOUT_MS,
      source: `node:${row.pm}:clone`,
    };
  }
}
