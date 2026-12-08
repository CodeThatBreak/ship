/** User-facing copy for the template editor — notices and error fallbacks
 *  live here instead of inline in hooks and components (§2.7). */
export const EDITOR_MESSAGES = {
  DETAIL_LOAD_FAILED: 'Failed to load the template.',
  PROVIDERS_LOAD_FAILED: "Couldn't load task providers.",
  REPOS_LOAD_FAILED: "Couldn't load repos.",
  NODE_PLACED: 'Node placed. Drag from one of its handles to connect it.',
  NODE_DUPLICATED: 'Node duplicated. Drag from one of its handles to connect it.',
  START_NODE_UNDELETABLE: "The Start node can't be deleted. It's the flow's entry. Rewire its edges instead.",
  BUILTIN_NODE_UNDUPLICATABLE: "Built-in nodes can't be duplicated. Add at most one from the palette.",
  START_NODE_ALREADY_PRESENT: 'Only one Start node is allowed. This template already has one.',
  SAVED_NEW_VERSION: 'Draft saved. New flows snapshot this version.',
  SAVED_KEPT_LOCAL_EDITS: 'Draft saved, newer local edits were kept on the canvas.',
  SAVE_FAILED: 'Failed to save the draft. Try again.',
  /** The running-flows banner (flow-lifecycle plan §2.2): flows run the graph
   *  snapshot taken at creation, so a structural save never disturbs them. */
  activeFlowsBanner: (count: number) =>
    count === 1
      ? '1 running flow keeps the graph it started with — changes apply to new flows only.'
      : `${count} running flows keep the graph they started with — changes apply to new flows only.`,
  duplicateEdge: (from: string, to: string) => `Nodes ${from} and ${to} are already connected.`,
  duplicateCatalogNode: (name: string) => `Only one "${name}" node is allowed. This template already has one.`,
} as const;
