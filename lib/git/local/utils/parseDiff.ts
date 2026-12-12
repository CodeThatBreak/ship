import 'server-only';

import type { DiffFile } from '../types/localGitTypes';

/**
 * Parse a unified git diff (`git diff` output) into per-file entries.
 *
 * Splits on `^diff --git ` chunk headers, takes the destination path (`b/…`)
 * from the header as the file name (falling back to the raw header line when
 * the `a/… b/…` pattern is absent), and counts added/removed lines per chunk
 * — excluding the `+++`/`---` file-header lines, which are not content.
 * Each entry keeps its full chunk (re-prefixed with `diff --git `) as `patch`.
 *
 * @param raw complete diff output; empty input yields an empty list
 * @returns one {@link DiffFile} per file chunk, in diff order
 */
export function parseDiff(raw: string): DiffFile[] {
  const files: DiffFile[] = [];
  const chunks = raw.split(/^diff --git /m).filter(Boolean);
  for (const c of chunks) {
    const head = c.split('\n', 1)[0];
    const m = head.match(/a\/(.+?) b\/(.+)/);
    const file = m ? m[2] : head;
    let additions = 0;
    let deletions = 0;
    for (const line of c.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) additions++;
      else if (line.startsWith('-') && !line.startsWith('---')) deletions++;
    }
    files.push({ file, patch: 'diff --git ' + c, additions, deletions });
  }
  return files;
}
