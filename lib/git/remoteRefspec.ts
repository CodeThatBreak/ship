import 'server-only';

/**
 * The fetch refspec that materializes `refs/remotes/origin/<branch>` for one
 * branch. A bare `git fetch origin <branch>` resolves through the configured
 * `remote.origin.fetch` rules: a wide clone (the default `+refs/heads/*`)
 * updates the remote-tracking ref, but a narrow clone — `--single-branch`, or
 * a repo whose fetch refspec was narrowed — writes only FETCH_HEAD. Callers
 * that fetch a branch in order to probe or check out `origin/<branch>` must
 * therefore name the mapping themselves, or a perfectly healthy branch looks
 * absent.
 *
 * The leading `+` keeps the update forced, matching the standard remote
 * refspec so a rebased/force-pushed branch still refreshes.
 */
export const refspecFor = (branch: string): string => `+refs/heads/${branch}:refs/remotes/origin/${branch}`;
