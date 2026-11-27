import "server-only";

import { NODE_TRIGGER_TYPE, WAIT_FOR } from "../../../constants/triggers";
import type { TemplateGraph } from "../../../types/template";

/**
 * The flowFactory.create start condition for non-`autoStart` creations
 * (pipeline-external-watch.md J1 — the "Standalone auto-start" decision; also
 * resolve-external-branch.md B1's UI-create half): start the walk whenever any
 * ENTRY-position node — no incoming `next` edge, so no upstream completion will
 * ever arm it; loop edges do NOT disqualify (the `armEntryCommentWaits` rule) —
 * is `auto` or a debounced-comments listener. `flowEngine.start` handles the
 * rest: auto/approval nodes with satisfied joins run, and entry-position
 * debounced-comments listeners arm their quiet window.
 */
export const hasAutoEntryPosition = (graph: TemplateGraph): boolean =>
  graph.nodes.some(
    (spec) =>
      isEntryPosition(graph, spec.key) &&
      (spec.trigger.type === NODE_TRIGGER_TYPE.AUTO ||
        (spec.trigger.type === NODE_TRIGGER_TYPE.DEBOUNCED && spec.trigger.waitFor === WAIT_FOR.COMMENTS)),
  );

/** Mirrors `armEntryCommentWaits`: an incoming edge with kind `next`
 *  disqualifies; loop edges do not. */
const isEntryPosition = (graph: TemplateGraph, key: string): boolean =>
  !graph.edges.some((e) => e.kind === "next" && e.to === key);
