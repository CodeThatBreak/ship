/**
 * The shared variable vocabulary (Phase 3): one shape for every picker
 * surface — the prompt editor's "@" popover, the per-field "Variables ▾"
 * pickers, and the later phases' condition builder / mapping picker.
 *
 * A group is a titled cluster of insertable fields:
 *
 *   • inputs   — this node's effective run input, `{{input.<field>}}`
 *                ("My inputs": the inherited parent merge overlaid with the
 *                node's `inputMap` mappings — logical: re-mapping a field's
 *                source never breaks a prompt that addresses it)
 *   • task     — the template's task context, `{{task.<key>}}` (no wiring)
 *   • upstream — one group per connected upstream node's published outputs,
 *                `{{nodes.<key>.output.<field>}}` (physical: keyed on the
 *                instance slug)
 *   • trigger  — the flow's start payload, `{{trigger.payload.<field>}}`
 *
 * The popover renders headers per group and only for non-empty groups;
 * search filters the fields flat across groups.
 */

export type VarGroupId = 'inputs' | 'task' | 'upstream' | 'trigger' | 'payload' | 'http-secrets' | 'registry';

export interface VarField {
  name: string;
  type?: string;
  description?: string;
  /** the raw ref inserted into the field — `{{input.summary}}`, … */
  insert: string;
}

export interface VarGroup {
  id: VarGroupId;
  /** "Inherited" / "Task" / "Upstream: Review" / "Trigger payload" */
  title: string;
  /** "merged from Review" / "the flow's task" / … — shown beside the title */
  origin?: string;
  fields: VarField[];
}

/**
 * One canonical registry variable as the server ships it (`variableDefs` on
 * /api/contracts' prompt sections, §3.7) — the built-in prompt bodies'
 * vocabulary. `internal` never reaches the UI: locked blocks are not
 * editable, so their vars are not offered (the server filters them).
 */
export interface RegistryVar {
  /** the canonical dotted name — `dev.message`, `mr.diff` */
  name: string;
  /** the popover row title */
  label: string;
  /** the popover row subtitle — where the value comes from */
  description: string;
}

/** One connected upstream node's pickable output fields (resolved contracts). */
export interface UpstreamVarSource {
  /** the instance key the `{{nodes.<key>.output.*}}` refs address */
  key: string;
  label: string;
  fields: { name: string; type?: string }[];
}

/** One pickable path in the expression boxes' autocomplete (Phase 5 Tier 2). */
export interface JsonataPathOption {
  /** the raw path inserted — `nodes.build.output.plan` */
  path: string;
  /** the group it came from ("Upstream: Build" / "Task") */
  group: string;
  type?: string;
  description?: string;
}
