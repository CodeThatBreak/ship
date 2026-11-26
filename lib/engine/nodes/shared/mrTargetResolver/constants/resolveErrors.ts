import "server-only";

/**
 * The shared neutral MR-resolution vocabulary (resolve-external-branch.md
 * F-R1/F-R2; pipeline-external-watch.md A4/I2). One copy for every resolver
 * consumer — pipeline, review, resolve — no per-node sermon. Host API /
 * credential failures are NOT wrapped into these messages: they propagate
 * typed and untouched (A6/A7 — no adoption, no silent retry).
 */

/** Named branch with no open MR on the git host (F-R1). */
export const noOpenMrMessage = (branchName: string): string =>
  `no open MR on the git host for branch ${branchName}`;

/** Unnamed fallback empty (F-R2) — neutral, no build sermon. */
export const NO_MERGE_REQUEST_YET =
  "no merge request yet — name a branch with an open MR or run a build first";

/** The host CR-state normalizations that count as open (`mr.state` is a raw string). */
export const OPEN_CR_STATES: readonly string[] = ["opened", "open"];
