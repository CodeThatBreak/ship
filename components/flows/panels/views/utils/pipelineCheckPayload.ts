import type { ActionPayload } from "../../context";

/** The `pipeline` action's payload (pipeline-external-watch.md H1): the
 *  composed model override plus the optionally named branch. The branch is
 *  trimmed, and an empty input sends `branch: undefined` so the fallback
 *  resolution chain (B — DB only) runs exactly as before. Mirrors the
 *  resolve action's `{ model, branch }` payload shape. */
export const pipelineCheckPayload = (model: string, branch: string): ActionPayload => ({
  model: model || undefined,
  branch: branch.trim() || undefined,
});
