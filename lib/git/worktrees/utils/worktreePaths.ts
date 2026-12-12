import 'server-only';

import fs from 'fs';
import path from 'path';

/** Path equality, tolerant of spelling/symlink differences and trailing slashes. */
export const samePath = (a: string, b: string): boolean => {
  const canon = (p: string): string => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      return path.resolve(p);
    }
  };
  return canon(a) === canon(b);
};

/** True when `inner` equals `outer` or lives inside it. */
export const containsPath = (outer: string, inner: string): boolean => {
  const rel = path.relative(path.resolve(outer), path.resolve(inner));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * Removal-target guard (Orca's rules): never remove an empty path, the repo
 * itself, the filesystem root, a path that CONTAINS the repo (the repo would
 * be nested inside the removal target), or the user's home.
 */
export const isDangerousWorktreeRemovalPath = (wtPath: string, repoPath: string, home?: string): boolean => {
  if (!wtPath.trim()) return true;
  if (samePath(wtPath, repoPath)) return true;
  const resolved = path.resolve(wtPath);
  if (resolved === path.parse(resolved).root) return true;
  if (containsPath(wtPath, repoPath)) return true; // repo nested inside the worktree
  if (home && (samePath(wtPath, home) || containsPath(wtPath, home))) return true;
  return false;
};
