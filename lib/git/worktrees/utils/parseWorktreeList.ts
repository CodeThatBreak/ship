import 'server-only';

import type { GitWorktreeInfo } from '../types/index';

/** "refs/heads/bugfix/x" → "bugfix/x"; ""/detached → null. */
export function worktreeBranchName(wt: Pick<GitWorktreeInfo, 'branch'>): string | null {
  return wt.branch.startsWith('refs/heads/') ? wt.branch.slice('refs/heads/'.length) : null;
}

/**
 * Parse the output of `git worktree list --porcelain` (NUL-delimited when
 * `nulDelimited`, the format the `-z` flag produces — paths can contain \n).
 */
export function parseWorktreeList(output: string, options: { nulDelimited?: boolean } = {}): GitWorktreeInfo[] {
  const blocks = options.nulDelimited
    ? splitNul(output)
    : output
        .trim()
        .split(/\r?\n\r?\n/)
        .map(b => b.trim().split(/\r?\n/));

  const worktrees: GitWorktreeInfo[] = [];
  for (const lines of blocks) {
    if (lines.length === 0) continue;
    let wt: GitWorktreeInfo | null = null;
    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        // `git worktree list` always emits the main working tree first
        wt = {
          path: line.slice('worktree '.length),
          head: '',
          branch: '',
          isBare: false,
          isMainWorktree: worktrees.length === 0,
          locked: false,
          prunable: false,
        };
      } else if (!wt) {
        continue; // field before any "worktree" header — ignore
      } else if (line.startsWith('HEAD ')) {
        wt.head = line.slice('HEAD '.length);
      } else if (line.startsWith('branch ')) {
        wt.branch = line.slice('branch '.length);
      } else if (line === 'bare') {
        wt.isBare = true;
      } else if (line === 'locked' || line.startsWith('locked ')) {
        wt.locked = true;
      } else if (line === 'prunable' || line.startsWith('prunable ')) {
        wt.prunable = true;
      }
    }
    if (wt?.path) worktrees.push(wt);
  }
  return worktrees;
}

function splitNul(output: string): string[][] {
  if (!output.includes('\0')) {
    // older git or a defensive fallback: line-delimited records
    return output
      .trim()
      .split(/\r?\n\r?\n/)
      .map(b => b.trim().split(/\r?\n/));
  }
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const field of output.split('\0')) {
    if (field) {
      current.push(field);
    } else if (current.length > 0) {
      blocks.push(current);
      current = [];
    }
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}
