/** Shared draft types for the template editor + node configurator. */
import { BUILTIN_TEMPLATE_ID, CATALOG_KEY } from '@/constants/nodeKind';

export interface EditorNode {
  /** instance key — unique in the template */
  key: string;
  /** the node_templates row backing this instance */
  nodeTemplateId: string;
  /** the backing row's catalog key ("plan", "start", …) — used to identify
   *  builtin nodes (isPlanNode) the same way the save-time lint does */
  catalogKey?: string | null;
  label: string;
  overrideLabel?: string | null;
  /** the stored/editor trigger shape — the ONE draft spelling is snake_case
   *  (`wait_for`, `wait_for_approval`), matching what the save path writes
   *  (templateStore.nodeTrigger). The canonical parser
   *  (lib/engine/templates/nodeTrigger.ts) normalizes it at runtime. */
  trigger: {
    type: string;
    minutes?: number;
    wait_for?: string;
    wait_for_approval?: boolean;
  };
  joinMode: string;
  config: Record<string, unknown>;
  inputMap: Record<string, unknown>;
  kind: string | null;
  icon: string | null;
  catalogName: string | null;
  isBuiltin: boolean;
  description?: string | null;
  /** the backing node_templates row is private to this template (the canvas
   *  creator's rows) — not yet promoted to the shared Library */
  isLocal?: boolean;
}

/** Partial node patch, or a functional patch from the current node row. */
export type EditorNodePatch = Partial<EditorNode> | ((node: EditorNode) => Partial<EditorNode>);

export const resolveEditorNodePatch = (node: EditorNode, patch: EditorNodePatch): EditorNode => {
  const partial = typeof patch === 'function' ? patch(node) : patch;
  return { ...node, ...partial };
};

export interface EditorEdge {
  from: string;
  to: string;
  kind: string;
  label: string | null;
  condition: string | null;
}

/**
 * A draft declarative node template (Phase 2): the palette's kind tiles place
 * in-memory instances backed by `nodeTemplateId: "draft:<n>"` — the def rides
 * in the draft's `pendingDefs` and becomes a persisted `node_templates` row
 * only when the template is Saved (PATCH `newNodeTemplates`).
 */
export interface DraftNodeDef {
  /** `draft:<n>` — matches the referencing instances' nodeTemplateId */
  draftId: string;
  kind: string;
  name: string;
  icon: string | null;
  description: string | null;
  config: Record<string, unknown>;
}

/** Draft ids are reserved by the save contract — never a real row id. */
export function isDraftNodeTemplateId(nodeTemplateId: string): boolean {
  return nodeTemplateId.startsWith('draft:');
}

export {
  contractConfigSignature,
  contractRelevantConfig,
  kindContractRequest,
  nodeContractRequest,
  type NodeContractRequest,
  type NodeContractRequestBody,
} from './utils/contractRequest';

/** One unrendered run-data block as the contract ships it. `id` marks the
 *  block as excludable via the node's `excluded_data_blocks` config (absent
 *  id = not excludable); `notice` is the developer-facing alert that rides
 *  the preview warnings when the node omits the block
 *  (run-data-selection.md §3.2). */
export interface TemplateDataBlock {
  /** the block's stable id — optional: blocks without one are not excludable */
  id?: string;
  /** the exclusion's consequence, surfaced when the block is omitted */
  notice?: string;
  /** the block's text with the {{placeholders}} intact */
  text: string;
}

/** A /api/contracts response. */
export interface NodeContract {
  key: string;
  label: string;
  kind: string;
  /** the contract's JSON-Schema fragments (object/properties form when declared) */
  input: unknown;
  output: unknown;
  /** decision nodes: the branch labels out-edges must carry (§4.3) */
  choices?: { label: string; description?: string; condition?: string }[];
  /**
   * The def's prompt templates as unrendered three-part sections (body /
   * locked rules / locked output contract) — the prompt-editing surfaces'
   * reference data. Built-ins ship one per owned template; declarative kinds
   * are free-standing prompts except the verify kind, whose verification
   * template (`verify_agent`) rides here so the Verification tab can prefill
   * the brief and list its registry variables.
   */
  prompt?: {
    key: string;
    label: string;
    description: string;
    variables: string[];
    /** the registry metadata per variable (popover, Variables section — §3.7) */
    variableDefs: {
      name: string;
      label: string;
      description: string;
      group: string;
      internal: boolean;
    }[];
    body: string;
    engineRules: string;
    outputContract: string;
    /** the unrendered run-data blocks (placeholders intact) */
    dataBlocks: TemplateDataBlock[];
  }[];
  config: {
    fields?: {
      key: string;
      label: string;
      type: string;
      help?: string;
      options?: { value: string; label: string; description?: string }[];
      optionIcons?: Record<string, string>;
      /** string fields: clearing writes an explicit null override */
      nullable?: boolean;
      /** numeric input constraints mirrored from the runtime schema */
      min?: number;
      max?: number;
      step?: number;
    }[];
    defaults?: Record<string, unknown>;
  };
}

/** A registered task provider (GET /api/tasks/providers) — the Task context
 *  panel's type picker and the {{task.*}} chip vocabulary across the editor. */
export interface TaskProviderInfo {
  kind: string;
  label: string;
  configured: boolean;
  contextFields: { key: string; label: string; type: string; required?: boolean }[];
}

/** Display label used everywhere: override wins, then catalog name, then key. */
export function nodeLabel(n: Pick<EditorNode, 'key' | 'overrideLabel' | 'catalogName'>): string {
  return n.overrideLabel || n.catalogName || n.key;
}

/**
 * A builtin plan node - the only kind that publishes plan-meta / the
 * plan_steps checklist. Mirrors isStartNode's id-or-name check: the seeded
 * row plus any future builtin "plan" row.
 */
export function isPlanNode(n: EditorNode): boolean {
  return (
    Boolean(n.isBuiltin) &&
    (n.nodeTemplateId === BUILTIN_TEMPLATE_ID.PLAN ||
      n.catalogKey === CATALOG_KEY.PLAN ||
      (n.catalogName ?? '').toLowerCase() === CATALOG_KEY.PLAN)
  );
}

/** Connection-derived relationships for one node (sidebar + configurator Inputs tab). */
export interface NodeRelationships {
  incoming: EditorEdge[];
  outgoing: EditorEdge[];
  /** no edge points at this node — it starts its own branch and carries the
   *  trigger ("entry node" — a relationship, not the Start catalog instance,
   *  which is the one `nt_start` row per template) */
  isEntry: boolean;
  /** no edges at all — needs a connection before it can be configured */
  isolated: boolean;
}

/**
 * Connection semantics of the builder:
 *  - a node with no incoming edges is an **entry node** — its trigger defines
 *    when its branch begins ("triggered branch");
 *  - every other node must be reached by an edge; a node with no edges at all
 *    is flagged isolated and can't be configured until it's wired in.
 */
export function nodeRelationships(nodes: EditorNode[], edges: EditorEdge[]): Record<string, NodeRelationships> {
  const map: Record<string, NodeRelationships> = {};
  for (const n of nodes) map[n.key] = { incoming: [], outgoing: [], isEntry: true, isolated: true };
  for (const e of edges) {
    if (map[e.to]) {
      map[e.to].incoming.push(e);
      map[e.to].isolated = false;
      map[e.to].isEntry = false;
    }
    if (map[e.from]) {
      map[e.from].outgoing.push(e);
      map[e.from].isolated = false;
    }
  }
  return map;
}
