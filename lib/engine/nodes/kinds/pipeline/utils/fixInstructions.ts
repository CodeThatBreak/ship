import 'server-only';

/**
 * The local-mode fix-run checkout instruction (pipeline-external-watch.md
 * F2), shared by the fix runner (run time) and the node's `previewPrompt` so
 * the wording cannot drift between the two assembly sites. Adopted external
 * branches are origin-only (the delivered resolve origin-only worktree
 * fallback), so the instruction gains "fetch" — a plain checkout cannot
 * resolve a branch that exists only on origin.
 */
export const fixCheckoutInstruction = (branch: string | null): string =>
  `Start by fetching origin and checking out branch ${branch}.`;
