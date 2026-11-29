import "server-only";

import { NODE_TRIGGER_TYPE, WAIT_FOR } from "../../../constants/triggers";
import type { TemplateGraph } from "../../../types/template";

/**
 * Whether the engine auto-starts a node whose trigger carries this shape —
 * `auto`, or a debounced-comments listener. The ONE predicate shared by the
 * flowFactory entry-position start check and the approval release's run
 * attribution ("the first downstream node the engine will actually start",
 * node-trigger-approval-split plan §3.2).
 */
export const triggerAutoStarts = (trigger: { type: string; waitFor?: string }): boolean =>
  trigger.type === NODE_TRIGGER_TYPE.AUTO ||
  (trigger.type === NODE_TRIGGER_TYPE.DEBOUNCED && trigger.waitFor === WAIT_FOR.COMMENTS);

/**
 * The flowFactory.create start condition for non-`autoStart` creations
 * (pipeline-external-watch.md J1 — the "Standalone auto-start" decision; also
 * resolve-external-branch.md B1's UI-create half): start the walk whenever any
 * ENTRY-position node — no incoming `next` edge, so no upstream completion will
 * ever arm it; loop edges do NOT disqualify (the `armEntryCommentWaits` rule) —
 * auto-starts ({@link triggerAutoStarts}). `flowEngine.start` handles the
 * rest: auto nodes (with or without the approval gate — the gate holds after
 * the run) with satisfied joins run, and entry-position debounced-comments
 * listeners arm their quiet window.
 */
export const hasAutoEntryPosition = (graph: TemplateGraph): boolean =>
  graph.nodes.some(
    (spec) =>
      isEntryPosition(graph, spec.key) && triggerAutoStarts(spec.trigger),
  );

/** Mirrors `armEntryCommentWaits`: an incoming edge with kind `next`
 *  disqualifies; loop edges do not. */
const isEntryPosition = (graph: TemplateGraph, key: string): boolean =>
  !graph.edges.some((e) => e.kind === "next" && e.to === key);
