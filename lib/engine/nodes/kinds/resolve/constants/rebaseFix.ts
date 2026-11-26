import "server-only";

/**
 * The bounded rebase turn's prompt (F-R5): the captured non-fast-forward push
 * output, then fetch/rebase/resolve/commit — the hookFix precedent with the
 * rebase-shaped instruction instead of the hook one.
 */
import { TemplateRenderer } from "../../../shared/templateRenderer";

export const rebaseFixPrompt = (rebaseDetail: string, branch: string): string =>
  TemplateRenderer.compose(
    `The engine's push of branch ${branch} was rejected because the remote branch moved ahead (non-fast-forward).`,
  )
    .addBlankLine()
    .section("Git push output", rebaseDetail)
    .addBlankLine()
    .addLine(
      "Run `git fetch origin`, then rebase this branch onto `origin/" +
        branch +
        "`, resolve any conflicts, and commit the result. Answer with one JSON object " +
        '{"summary": "<what you did>"} — the engine will re-push once.',
    )
    .build();
