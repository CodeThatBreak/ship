import 'server-only';

import path from 'path';
import { containsPath } from '../../../../utils/worktreePaths';
import { DENIED_SHARED_DIR_SEGMENTS } from '../constants/index';

/**
 * Normalize and validate a hub-relative shared_dirs spec (rejects traversal and
 * denied segments anywhere in the path).
 */
export const normalizeSharedDirSpec = (raw: string): string => {
  const spec = path.posix.normalize(raw.replace(/\\/g, '/')).replace(/\/+$/, '');
  if (!spec || spec === '.') {
    throw new Error('shared_dirs entry must not be empty');
  }
  if (path.posix.isAbsolute(spec)) {
    throw new Error(`shared_dirs entry must be relative: ${raw}`);
  }
  if (spec === '..' || spec.startsWith('../') || spec.split('/').some(s => s === '..')) {
    throw new Error(`shared_dirs entry must stay inside the worktree: ${raw}`);
  }
  for (const seg of spec.split('/')) {
    if (seg && DENIED_SHARED_DIR_SEGMENTS.has(seg)) {
      throw new Error(`refusing to symlink ${seg}. Dep trees must be copied, never linked`);
    }
  }
  return spec;
};

export const sharedDirPaths = (hub: string, wt: string, spec: string): { src: string; dst: string; rel: string } => {
  const rel = normalizeSharedDirSpec(spec);
  const src = path.resolve(hub, rel);
  const dst = path.resolve(wt, rel);
  if (!containsPath(hub, src)) {
    throw new Error(`shared_dirs entry escapes the hub checkout: ${spec}`);
  }
  if (!containsPath(wt, dst)) {
    throw new Error(`shared_dirs entry escapes the worktree: ${spec}`);
  }
  return { src, dst, rel };
};
