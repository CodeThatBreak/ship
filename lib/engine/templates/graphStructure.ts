import "server-only";

import type { LintProblem } from "@/types/templateLint";
import { NODE_TRIGGER_TYPE, WAIT_FOR } from "../constants/triggers";
import { NODE_KEYS } from "../constants/nodeKeys";
import {
  edgeDedupeKey,
  TEMPLATE_NODE_KEY_PATTERN,
} from "@/constants/templateGraph";

export interface GraphStructureNode {
  key: string;
  nodeTemplateId: string;
  config?: Record<string, unknown>;
  /** The node's raw trigger payload ({type, minutes?, wait_for?}) — optional
   *  because not every caller needs the trigger rules; both save and /validate
   *  call sites pass it (pipeline-external-watch.md H7: the debounced +
   *  pipeline misconfiguration blocks here, at authoring time). */
  trigger?: unknown;
  /** The node's input map (input field → expression) — optional for the same
   *  reason (build-standalone-flows.md A4: the entry-build misconfiguration
   *  blocks here, at authoring time). Unlike the raw trigger's `wait_for`,
   *  only the camelCase spelling reaches this lint: YAML's snake_case
   *  `input_map` is converted by templateYaml before the store call. */
  inputMap?: Record<string, unknown>;
}

export interface GraphStructureEdge {
  from: string;
  to: string;
  kind?: string;
  label?: string | null;
  condition?: string | null;
}

/** Catalog row fields needed for structural graph rules. */
export interface GraphStructureNodeTemplate {
  kind: string;
  key: string;
  isBuiltin: boolean;
  /** decision choice labels when kind === "decision" */
  decisionChoices?: string[];
}

const NEXT_CYCLE_MESSAGE =
  "the next-edge graph has a cycle — use a loop edge for re-entry";

const DEBOUNCED_PIPELINE_MESSAGE =
  "a debounced node can only wait for comments — put the pipeline wait on an auto node's wait_for";

/** A4 (build-standalone-flows.md): an entry-position auto build with no plan
 *  source burns a failed node at every flow creation (the trigger runs and the
 *  run input has no `plan`) — the H7 precedent: block the misconfiguration at
 *  authoring time. The plan artifact's presence is runtime knowledge, so the
 *  lint checks the input_map only (design trade-off 5). */
const ENTRY_BUILD_PLAN_MESSAGE =
  "an entry auto build has no plan source — put a plan node upstream, or feed plan via the node's input_map";

/** E3 (review-standalone-flows.md): an entry-position auto review with no
 *  `branchName` mapping has no MR source at creation time — the review input
 *  contract is thin (every field optional), so the trigger passes validation
 *  with an empty input, runs, and dies on the resolver's NO_MERGE_REQUEST_YET
 *  throw, burning a failed node at every flow creation (the A4 precedent:
 *  block the misconfiguration at authoring time). The MR's existence is
 *  runtime knowledge, so the lint checks the input_map only. */
const ENTRY_REVIEW_BRANCH_MESSAGE =
  "an entry auto review has no merge request source — put a build or pipeline upstream, map branchName via the node's input_map, or use the debounced-comments trigger to wait for an attached MR";

/** H7 (pipeline-external-watch.md): `debounced` + `wait_for: pipeline` is a
 *  misconfiguration — the debounced arm path only handles the comments source,
 *  so the node would hold `pending` forever. Blocked at authoring time (the
 *  raw trigger keeps the snake_case `wait_for` key the client + seeder write;
 *  the camelCase spelling is accepted for parity with the TS vocabulary). */
const lintDebouncedWaitFor = (node: GraphStructureNode, key: string, problems: LintProblem[]): void => {
  if (node.trigger == null || typeof node.trigger !== "object" || Array.isArray(node.trigger)) return;
  const rec = node.trigger as Record<string, unknown>;
  if (rec.type !== NODE_TRIGGER_TYPE.DEBOUNCED) return;
  const waitFor = typeof rec.wait_for === "string" ? rec.wait_for : rec.waitFor;
  if (waitFor === WAIT_FOR.PIPELINE) {
    problems.push({
      where: `node "${key}"`,
      message: DEBOUNCED_PIPELINE_MESSAGE,
      nodeKey: key,
    });
  }
};

/** A4 (build-standalone-flows.md): fires when a built-in build node is
 *  ENTRY-position (no incoming `next` edge — loop edges do not disqualify,
 *  the `armEntryCommentWaits`/isEntryPosition rule), its trigger is `auto`
 *  and does not wait on `webhook`/`timer` (those materialize at delivery
 *  time, not at creation — see stageRunner.startNodeStage's wait-arm
 *  branches), and the node's input_map has no `plan` mapping. */
const lintEntryBuildPlanSource = (
  node: GraphStructureNode,
  key: string,
  nt: GraphStructureNodeTemplate | null,
  problems: LintProblem[],
): void => {
  // the built-in build row identifies itself by catalog key, not kind —
  // node_templates.kind is "builtin" for every built-in (lintTemplate reads
  // `isBuiltin && nt.key` the same way for its pipeline rule)
  if (!nt?.isBuiltin || nt.key !== NODE_KEYS.BUILD) return;
  if (node.trigger == null || typeof node.trigger !== "object" || Array.isArray(node.trigger)) return;
  const rec = node.trigger as Record<string, unknown>;
  if (rec.type !== NODE_TRIGGER_TYPE.AUTO) return;
  const waitFor = typeof rec.wait_for === "string" ? rec.wait_for : rec.waitFor;
  if (waitFor === WAIT_FOR.WEBHOOK || waitFor === WAIT_FOR.TIMER) return;
  // presence check only — value evaluation is runtime work (design trade-off 5)
  const planExpr = node.inputMap?.plan;
  if (typeof planExpr === "string" && planExpr.trim()) return;
  problems.push({
    where: `node "${key}"`,
    message: ENTRY_BUILD_PLAN_MESSAGE,
    nodeKey: key,
  });
};

/** E3 (review-standalone-flows.md): fires when a built-in review node is
 *  ENTRY-position (no incoming `next` edge — loop edges do not disqualify,
 *  the same isEntryPosition rule A4 reads), its trigger is `auto` and does
 *  not wait on `webhook`/`timer` (and `debounced-comments` never gets here —
 *  its trigger type already defers the run until an MR can exist), and the
 *  node's input_map has no `branchName` mapping. Mirrors
 *  lintEntryBuildPlanSource shape-for-shape. */
const lintEntryReviewBranchSource = (
  node: GraphStructureNode,
  key: string,
  nt: GraphStructureNodeTemplate | null,
  problems: LintProblem[],
): void => {
  if (!nt?.isBuiltin || nt.key !== NODE_KEYS.REVIEW) return;
  if (node.trigger == null || typeof node.trigger !== "object" || Array.isArray(node.trigger)) return;
  const rec = node.trigger as Record<string, unknown>;
  if (rec.type !== NODE_TRIGGER_TYPE.AUTO) return;
  const waitFor = typeof rec.wait_for === "string" ? rec.wait_for : rec.waitFor;
  if (waitFor === WAIT_FOR.WEBHOOK || waitFor === WAIT_FOR.TIMER) return;
  // presence check only — value evaluation is runtime work (the A4 trade-off)
  const branchExpr = node.inputMap?.branchName;
  if (typeof branchExpr === "string" && branchExpr.trim()) return;
  problems.push({
    where: `node "${key}"`,
    message: ENTRY_REVIEW_BRANCH_MESSAGE,
    nodeKey: key,
  });
};

/** Pure structural template graph rules shared by save, /validate and import. */
export const lintGraphStructure = (
  nodes: GraphStructureNode[],
  edges: GraphStructureEdge[],
  resolveNodeTemplate: (node: GraphStructureNode) => GraphStructureNodeTemplate | null,
): LintProblem[] => {
  const problems: LintProblem[] = [];
  if (!Array.isArray(nodes)) {
    problems.push({ where: "template", message: "a template needs a nodes array" });
    return problems;
  }

  const keys = new Set<string>();
  const kindByKey = new Map<string, string>();

  for (const n of nodes) {
    const key = (n.key ?? "").trim();
    if (!TEMPLATE_NODE_KEY_PATTERN.test(key)) {
      problems.push({
        where: `node "${key || "(empty)"}"`,
        message: `invalid node key "${key}" (letters, digits, underscores)`,
        nodeKey: key || undefined,
      });
    }
    if (keys.has(key)) {
      problems.push({
        where: `node "${key}"`,
        message: `duplicate node key "${key}"`,
        nodeKey: key,
      });
    }
    const ntId = n.nodeTemplateId?.trim() ?? "";
    if (!ntId) {
      problems.push({
        where: `node "${key}"`,
        message: `node "${key}" is missing its node template`,
        nodeKey: key,
      });
    }
    const nt = ntId ? resolveNodeTemplate(n) : null;
    if (ntId && !nt) {
      problems.push({
        where: `node "${key}"`,
        message: `unknown node template for "${key}"`,
        nodeKey: key,
      });
    }
    if (nt?.isBuiltin && key !== nt.key) {
      problems.push({
        where: `node "${key}"`,
        message: `built-in instances must use the key "${nt.key}"`,
        nodeKey: key,
      });
    }
    lintDebouncedWaitFor(n, key, problems);
    if (key) {
      keys.add(key);
      if (nt) kindByKey.set(key, nt.kind);
    }
  }

  const normalizedEdges: {
    from: string;
    to: string;
    kind: "next" | "loop";
    label: string | null;
    condition: string | null;
    edgeIndex: number;
  }[] = [];

  const seenDedupe = new Set<string>();
  for (const [i, e] of (edges ?? []).entries()) {
    if (!keys.has(e.from)) {
      problems.push({
        where: `edge ${e.from} → ${e.to}`,
        message: `edge from unknown node "${e.from}"`,
        edgeIndex: i,
      });
    }
    if (!keys.has(e.to)) {
      problems.push({
        where: `edge ${e.from} → ${e.to}`,
        message: `edge to unknown node "${e.to}"`,
        edgeIndex: i,
      });
    }
    if (e.from === e.to) {
      problems.push({
        where: `edge ${e.from} → ${e.to}`,
        message: `self-edge on "${e.from}"`,
        edgeIndex: i,
      });
    }
    const kind = e.kind === "loop" ? "loop" : "next";
    const label = e.label?.trim() || null;
    const dedupe = edgeDedupeKey(e.from, e.to, label);
    if (seenDedupe.has(dedupe)) {
      problems.push({
        where: `edge ${e.from} → ${e.to}`,
        message: `duplicate edge ${e.from} → ${e.to}${label ? ` (${label})` : ""}`,
        edgeIndex: i,
      });
    }
    seenDedupe.add(dedupe);

    const sourceKind = kindByKey.get(e.from);
    if (label && sourceKind && sourceKind !== "decision") {
      problems.push({
        where: `edge ${e.from} → ${e.to}`,
        message: "branch labels are only allowed on decision out-edges",
        edgeIndex: i,
      });
    }
    if (e.condition?.trim() && sourceKind === "decision" && kind === "next") {
      problems.push({
        where: `edge ${e.from} → ${e.to}`,
        message: "decision branches are chosen by label, not edge conditions",
        edgeIndex: i,
      });
    }

    normalizedEdges.push({
      from: e.from,
      to: e.to,
      kind,
      label,
      condition: e.condition?.trim() || null,
      edgeIndex: i,
    });
  }

  for (const n of nodes) {
    const key = (n.key ?? "").trim();
    const nt = resolveNodeTemplate(n);
    if (!nt || nt.kind !== "decision") continue;
    const choices = new Set(nt.decisionChoices ?? []);
    const outEdges = normalizedEdges.filter((e) => e.from === key && e.kind === "next");
    if (!outEdges.length) {
      problems.push({
        where: `node "${key}"`,
        message: `decision node "${key}" needs at least one outgoing edge`,
        nodeKey: key,
      });
    }
    for (const e of outEdges) {
      if (!e.label) {
        problems.push({
          where: `edge ${e.from} → ${e.to}`,
          message: `edge ${e.from} → ${e.to} out of decision "${key}" needs a branch label`,
          edgeIndex: e.edgeIndex,
        });
      } else if (choices.size && !choices.has(e.label)) {
        problems.push({
          where: `edge ${e.from} → ${e.to}`,
          message: `edge ${e.from} → ${e.to} label "${e.label}" is not one of decision "${key}"'s choices (${[...choices].join(", ")})`,
          edgeIndex: e.edgeIndex,
        });
      }
    }
  }

  // A4's entry-position check needs the edge kinds, so it runs as a second
  // node pass over the normalized edges — the decision rules' pattern (the
  // edges loop normalizes kinds before any per-node rule reads them).
  const incomingNext = new Set(
    normalizedEdges.filter((e) => e.kind === "next").map((e) => e.to),
  );
  for (const n of nodes) {
    const key = (n.key ?? "").trim();
    // mirror entryPositionStart.isEntryPosition: an incoming `next` edge means
    // an upstream completion will arm the node; loop edges do not disqualify
    if (incomingNext.has(key)) continue;
    const nt = resolveNodeTemplate(n);
    lintEntryBuildPlanSource(n, key, nt, problems);
    lintEntryReviewBranchSource(n, key, nt, problems);
  }

  const nextAdj = new Map<string, string[]>();
  for (const e of normalizedEdges) {
    if (e.kind !== "next") continue;
    const list = nextAdj.get(e.from) ?? [];
    list.push(e.to);
    nextAdj.set(e.from, list);
  }
  if (hasNextEdgeCycle(keys, nextAdj)) {
    problems.push({ where: "template", message: NEXT_CYCLE_MESSAGE });
  }

  return problems;
};

const hasNextEdgeCycle = (keys: Set<string>, adj: Map<string, string[]>): boolean => {
  const state = new Map<string, 0 | 1 | 2>();
  for (const k of keys) state.set(k, 0);

  const visit = (k: string): boolean => {
    const s = state.get(k) ?? 0;
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(k, 1);
    for (const next of adj.get(k) ?? []) {
      if (visit(next)) return true;
    }
    state.set(k, 2);
    return false;
  };

  for (const k of keys) {
    if ((state.get(k) ?? 0) === 0 && visit(k)) return true;
  }
  return false;
};

export const graphStructureError = (problems: LintProblem[]): string | null =>
  problems.length
    ? problems.map((p) => (p.where ? `${p.where}: ${p.message}` : p.message)).join("\n")
    : null;
