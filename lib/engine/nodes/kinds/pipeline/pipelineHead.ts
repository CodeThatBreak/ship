import "server-only";

import type { ChangeRequest, GitHostResolver, Pipeline } from "../../../ports/gitHost";

/**
 * Result of resolving the MR head pipeline against the MR head SHA. The
 * fetched CR's raw host `state` rides along on every kind that has a CR in
 * hand (`ok` / `none` / `stale`) — the gate's MR-state release (G4,
 * pipeline-external-watch.md) is a free check per cycle. The `error` kind has
 * no CR and carries nothing; `mrState` is null only when no CR was fetched at
 * all (never happens on a non-error lookup from the loop).
 */
export type HeadPipelineLookup =
  | { kind: "ok"; pipe: Pipeline; mrState: string | null }
  | { kind: "none"; mrState: string | null }
  | { kind: "stale"; mrState: string | null }
  | { kind: "error" };

/**
 * Classify MR head pipeline lookup — API failures, missing pipeline, stale SHA,
 * and a current head pipeline are distinct (CR-075). Pure: kind semantics are
 * unchanged by the `mrState` carry (a stale/failed pipeline is still classified
 * as before — only the merged/closed release consumes the state).
 */
export const classifyHeadPipeline = (
  cr: ChangeRequest | null,
  crFailed: boolean,
  pipe: Pipeline | null,
  pipeFailed: boolean,
): HeadPipelineLookup => {
  if (crFailed) return { kind: "error" };
  if (!cr) return { kind: "none", mrState: null };
  if (!cr.headPipeline) return { kind: "none", mrState: cr.state };
  if (pipeFailed || !pipe) return { kind: "error" };
  if (cr.sha && pipe.sha && pipe.sha !== cr.sha) return { kind: "stale", mrState: cr.state };
  return { kind: "ok", pipe, mrState: cr.state };
};

/** A head that cannot be verified as current invalidates the watched id. */
export const invalidateWatchedIdForHead = (
  headLookup: HeadPipelineLookup,
  progress: { watchedId: number | null },
): boolean => {
  if (headLookup.kind === "ok") return false;
  if (progress.watchedId === null) return false;
  progress.watchedId = null;
  return true;
};

/** True when the gate should not auto-trigger a pipeline (grace or API backoff). */
export const shouldDeferPipelineTrigger = (
  head: HeadPipelineLookup,
  inFixGrace: boolean,
): boolean => head.kind === "error" || inFixGrace;

/**
 * Fetch + classify the MR's current head pipeline — the gate's single source
 * of truth for "what should the gate be watching" (a push, retry, or UI
 * start supersedes the watched id; the head is the only status worth
 * reporting). The CR is read first — its raw `state` rides the lookup (the
 * G4 MR-state release input) — then the head pipeline is validated against
 * the MR head sha: a pipeline for an older sha is stale (a push superseded
 * it) and treated as "no pipeline" so a fresh one gets triggered.
 */
export const fetchHeadPipeline = async (
  hosts: GitHostResolver,
  repoUrl: string,
  executionMode: string | null | undefined,
  mrIid: number,
): Promise<HeadPipelineLookup> => {
  const host = await hosts.forRepo(repoUrl, executionMode);
  let crFailed = false;
  let cr: ChangeRequest | null = null;
  try {
    cr = await host.getChangeRequest(repoUrl, mrIid);
  } catch {
    crFailed = true;
  }
  const hp = cr?.headPipeline;
  if (crFailed || !hp) {
    return classifyHeadPipeline(cr, crFailed, null, false);
  }
  let pipeFailed = false;
  let pipe: Pipeline | null = null;
  try {
    pipe = await host.getPipeline(repoUrl, hp.id);
  } catch {
    pipeFailed = true;
  }
  return classifyHeadPipeline(cr, false, pipe, pipeFailed);
};
