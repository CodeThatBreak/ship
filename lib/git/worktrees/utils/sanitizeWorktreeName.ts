import 'server-only';

import { WORKTREE_NAME_MAX_LENGTH } from '../constants/index';

/**
 * Sanitize a free-text name into a path/ref-safe slug (Orca's rules):
 * unicode-folded, lowercase, separators → hyphen, no `..` (git ref-format
 * rejects it), no leading/trailing separators, capped at 48 chars.
 */
export function sanitizeWorktreeName(input: string): string {
  return (
    input
      .replace(/[\u2018\u2019]/g, "'")
      // contractions and possessives must not become stray "t"/"s" tokens
      .replace(/([\p{L}\p{N}])'(?=[\p{L}\p{N}])/gu, '$1')
      .replace(/(^|[^\p{L}\p{N}])'(?=[\p{L}\p{N}])/gu, '$1')
      .replace(/([\p{L}\p{N}])'(?=$|[^\p{L}\p{N}])/gu, '$1')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '') // fold accented letters to ASCII
      .trim()
      .toLowerCase()
      .replace(/[\\/]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/\.{2,}/g, '.')
      .replace(/^[.-]+|[.-]+$/g, '')
      .slice(0, WORKTREE_NAME_MAX_LENGTH)
      .replace(/[-._]+$/g, '')
  );
}
