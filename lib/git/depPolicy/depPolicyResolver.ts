import 'server-only';

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DEFAULT_SETUP_TIMEOUT_MS, DEFAULT_SYNC_GLOBS, SKIP_WALK_DIRS } from './constants';
import { EcosystemRule } from './ecosystem/ecosystemRule';
import { NodeRule } from './ecosystem/nodeRule';
import { DepStrategy } from './constants/depStrategy';
import type { DepPolicy, RepoDepOverrides } from './types';
import { globToRegExp } from './utils/globToRegExp';

/**
 * Resolves a repo's dependency-setup policy from its tree: per-repo
 * overrides first, then the ecosystem rules, then none. Adding an
 * ecosystem means adding a rule to the table below, never editing
 * engine/node logic. Stateless beyond that table, so one shared
 * instance is safe.
 */
export class DepPolicyResolver {
  /** The ecosystem table — adding an ecosystem is appending a rule here. */
  private readonly rules: EcosystemRule[] = [
    new NodeRule(),
    // No other ecosystems yet — the core must work with zero rows.
  ];

  resolve(input: { hubPath: string; overrides?: RepoDepOverrides | null }): DepPolicy {
    const overrides = input.overrides ?? {};
    // Per-repo overrides win over everything — odd repos are configuration.
    if (overrides.skipInstall) {
      return { strategy: DepStrategy.None, source: 'override:skip_install' };
    }
    const installCommand = overrides.installCommand?.trim();
    if (installCommand) {
      return {
        strategy: DepStrategy.Command,
        command: installCommand,
        timeoutMs: DEFAULT_SETUP_TIMEOUT_MS,
        source: 'override:install_command',
      };
    }
    for (const rule of this.rules) {
      if (rule.applies(input.hubPath)) return rule.policy(input.hubPath);
    }
    return { strategy: DepStrategy.None, source: 'no recognized manifest+lockfile' };
  }

  // ── path-list / glob helpers (shared with the setup executor) ────────────

  /** Split a free-form path-list field (`syncPaths` / `sharedDirs`). */
  parsePathList(raw: string | null | undefined): string[] {
    if (!raw) return [];
    return raw
      .split(/[\s,;]+/)
      .map(s => s.trim())
      .filter(Boolean);
  }

  /**
   * Effective config-sync globs: defaults when `syncPaths` is unset
   * (null/undefined); an explicitly empty override disables sync.
   */
  resolveSyncGlobs(overrides?: RepoDepOverrides | null): string[] {
    if (overrides?.syncPaths == null) return [...DEFAULT_SYNC_GLOBS];
    return this.parsePathList(overrides.syncPaths);
  }

  /**
   * Expand globs against a tree into concrete relative paths (files and
   * directories). Bounded walk: skips .git/node_modules, depth 4, 5000 entries.
   */
  expandSyncPaths(treePath: string, globs: string[], opts: { maxDepth?: number; maxEntries?: number } = {}): string[] {
    const regexes = globs.map(globToRegExp).filter(r => r.source !== '^$');
    if (!regexes.length) return [];

    const { maxDepth = 4, maxEntries = 5000 } = opts;

    const out: string[] = [];
    let seen = 0;
    const matches = (rel: string) => regexes.some(re => re.test(rel));
    const walk = (rel: string, depth: number): void => {
      if (depth > maxDepth || seen > maxEntries) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(path.join(treePath, rel || '.'), { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (++seen > maxEntries) return;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (SKIP_WALK_DIRS.has(e.name)) continue;
        const isDir = e.isDirectory();
        // match before descending — and descend REGARDLESS: a glob with a
        // separator ("config/*.ini") needs non-matching parents walked
        if (matches(r)) out.push(r);
        if (isDir) walk(r, depth + 1);
      }
    };
    walk('', 0);
    return out;
  }

  /** Lockfile fingerprint used by the executor's clone gate (sha256 of bytes). */
  hashFile(p: string): string | null {
    try {
      return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    } catch {
      return null;
    }
  }
}

/** Shared dep-policy resolver (stateless, plain module const). */
export const depPolicies = new DepPolicyResolver();
