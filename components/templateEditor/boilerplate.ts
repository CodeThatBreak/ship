/**
 * Boilerplate definitions for new Template Nodes (§8): a working starter
 * config per declarative kind, so a node is never born blank — the author
 * places/creates it ready to run and only remaps its inputs or tweaks the
 * knobs. The keys are exactly what the runtime classes declare in their
 * `configFields` (the schema-driven forms edit the same shape), and the
 * server re-validates the config through the kind's zod schema at save time,
 * so unknown keys would never persist anyway.
 */

import {
  NODE_KIND,
  type NodeKind,
} from "@/constants/nodeKind";

/** @deprecated Prefer {@link NodeKind} from `@/constants/node-kind`. */
export type NodeTemplateKind = NodeKind;

export const NODE_TEMPLATE_KINDS: NodeKind[] = [
  NODE_KIND.AGENT,
  NODE_KIND.DECISION,
  NODE_KIND.HTTP,
  NODE_KIND.SCRIPT,
];

/** Boilerplate display description per kind (the create dialog / palette seed). */
export const NODE_KIND_DESCRIPTIONS: Record<NodeKind, string> = {
  agent: "Agent run — reusable from the Library once saved",
  decision: "Branch pick — reusable from the Library once saved",
  http: "HTTP request — reusable from the Library once saved",
  script: "Script run — reusable from the Library once saved",
};

/** A working starter definition per kind. Copy per node — never share
 *  references (the forms mutate their copies' arrays/objects in place). */
export const NODE_BOILERPLATE: Record<NodeKind, Record<string, unknown>> = {
  agent: {
    mode: "plan",
    prompt: [
      'You are working on task "{{task.key}} — {{task.summary}}".',
      "",
      "Task description:",
      "{{task.description}}",
      "",
      "Instructions:",
      "1. <what this agent should do — the previous node's output arrives as the run input; reference its fields as {{input.<field>}}>",
      "",
      "Return your result as markdown.",
    ].join("\n"),
    model: null,
    output: "markdown",
  },
  decision: {
    source: "manual",
    question: "",
    choices: [
      { label: "yes", description: "proceed" },
      { label: "no", description: "stop here" },
    ],
    pass: {},
  },
  http: {
    url: "https://api.example.com/v1/resource",
    method: "GET",
    headers: { Accept: "application/json" },
    body: null,
    timeout_ms: 30_000,
    response_map: null,
  },
  script: {
    runtime: "shell",
    script: [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      "",
      "# stdin: the mapped input JSON — $DEVFLOW_INPUT holds it too",
      "",
      "echo 'todo'",
    ].join("\n"),
    cwd: "repo",
    timeout_ms: 120_000,
    env: [],
    output_schema: null,
  },
};

/** The kind's boilerplate as a fresh deep copy (an unknown kind → empty —
 *  the form still renders from the contract, the save validates the rest). */
export function boilerplateFor(kind: string): Record<string, unknown> {
  const seed = NODE_BOILERPLATE[kind as NodeKind];
  return seed ? (structuredClone(seed) as Record<string, unknown>) : {};
}
