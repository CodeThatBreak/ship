import 'server-only';

/**
 * The deps-setup advisory appended to run/refine instructions (empty when
 * setup succeeded): the agent self-repairs by running the repo's dependency
 * setup itself before building/testing. ONE author (prompt-mechanism.md
 * §3.4): build's prompt context (`run.implementNote`) and the build refine
 * append render through it — the harness's worktree-ensure path no longer
 * appends its own copy, so a build run carries the sentence exactly once.
 */
export const setupAdvisory = (setupNote: string | null | undefined): string =>
  setupNote
    ? `\n${setupNote} If the changes need dependencies, run the repo's dependency setup yourself before building/testing.`
    : '';
