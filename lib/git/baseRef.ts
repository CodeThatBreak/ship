import 'server-only';

import { BaseRefNotFoundError } from './errors/baseRefNotFoundError';

/**
 * Resolves the git base ref that worktrees and diffs are anchored against.
 *
 * Resolution always walks a candidate chain — `origin/<base>` → `<base>` →
 * `origin/master` → `master` — and never falls back to the hub's checked-out
 * HEAD: the hub branch is whatever the developer last touched, so
 * branching or diffing against it silently produces the wrong baseline.
 */
export class BaseRef {
  /**
   * Expands a user-supplied base into the configured ref and the ordered
   * candidate chain to try against the repository.
   *
   * `origin/<base>` is tried first so resolution prefers the authoritative
   * remote state over any stale local branch of the same name; `<base>`
   * follows as a local override (e.g. before the branch has been pushed);
   * `origin/master`/`master` are last-resort defaults for repos that still use
   * `master` as their trunk. The bare configured value is used as-is when it
   * is already fully qualified (`refs/…` or `origin/…`).
   *
   * @param base optional base branch name; defaults to `main` when empty
   * @returns the configured ref name and the candidate chain to probe
   */
  static readonly candidates = (base?: string): { configured: string; candidates: readonly string[] } => {
    const configured = base?.trim() || 'main';
    const candidates = [
      configured.startsWith('refs/') || configured.startsWith('origin/') ? configured : `origin/${configured}`,
      configured,
      'origin/master',
      'master',
    ] as const;
    return { configured, candidates };
  };

  /**
   * Resolves the base ref by probing each candidate in order and
   * returning the first ref that exists in the repository.
   *
   * `refExists` is injected so callers supply their own git plumbing and tests
   * can stub existence without a real repo. Throws {@link BaseRefNotFoundError}
   * when no candidate exists — deliberately never falling back to the hub's
   * checked-out HEAD, which would silently anchor the worktree to unrelated
   * local work.
   *
   * @param refExists async predicate reporting whether a ref resolves
   * @param base optional base branch name; defaults to `main` when empty
   * @returns the first candidate ref that exists
   * @throws {BaseRefNotFoundError} when no candidate ref exists
   */
  static readonly resolve = async (
    refExists: (ref: string) => Promise<boolean>,
    base?: string
  ): Promise<string> => {
    const { configured, candidates } = BaseRef.candidates(base);
    for (const candidate of candidates) {
      if (await refExists(candidate)) return candidate;
    }
    throw new BaseRefNotFoundError(configured, candidates);
  };

  /**
   * Best available base ref candidates for diff/base picks, mirroring
   * {@link BaseRef.candidates} without the configured-ref expansion.
   *
   * Unlike {@link BaseRef.resolve} this does not throw: callers
   * iterate the chain themselves and degrade gracefully (e.g. fall back to a
   * best-effort diff) when nothing matches, instead of failing the request.
   *
   * @param baseBranch trunk/base branch to anchor diffs against
   * @returns ordered candidate refs, remote-first
   */
  static readonly diffCandidates = (baseBranch: string): readonly string[] =>
    [`origin/${baseBranch}`, baseBranch, 'origin/master', 'master'] as const;
}
