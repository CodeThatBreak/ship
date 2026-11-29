/** Option catalogs and copy for the template editor. */

import type { StartFieldType } from "@/modules/startContract/types";

/** Node trigger types — rendered as heading + gray description in the picker.
 *  Approval is not a start mode: it is the independent `wait_for_approval`
 *  gate (node-trigger-approval-split plan §2). */
export const TRIGGER_TYPES: Record<string, { label: string; description: string }> = {
  auto: { label: "Auto", description: "Runs when joins are satisfied" },
  manual: { label: "Manual", description: "Runs when you click run" },
  debounced: { label: "Debounced", description: "Runs after a quiet period following events" },
};

export interface WaitForSource {
  value: string;
  label: string;
  description: string;
  /** the variable this event publishes into the run context — enforced:
   *  present and required while the source is selected, never authorable */
  contextField?: { key: string; type: StartFieldType };
}

/** Wait-for sources, grouped for the picker (flat list kept for lookups).
 *  Pipeline and comment waits are engine-managed (the CI gate and the
 *  debounced comment wait) — they are not author-selectable here. */
export const WAIT_FOR_GROUPS: { label: string; sources: WaitForSource[] }[] = [
  {
    label: "Resumes",
    sources: [
      { value: "webhook", label: "Webhook", description: "An inbound hook delivery resumes the node" },
      { value: "timer", label: "Timer", description: "Resumes after a delay (minutes below)" },
    ],
  },
];

export const WAIT_FOR_SOURCES: WaitForSource[] = WAIT_FOR_GROUPS.flatMap((g) => g.sources);

/** The approval gate — the independent `wait_for_approval` toggle every node
 *  kind carries (node-trigger-approval-split plan §6.1). One spelling home
 *  for the badge, the drawer heading, and the configurator field. */
export const TRIGGER_APPROVAL_LABEL = {
  /** the builder badge: `[auto] [approval]` */
  BADGE: "approval",
  /** the drawer heading suffix: `Auto + approval` */
  HEADING_SUFFIX: "+ approval",
} as const;

/** The configurator's approval-gate field copy (ApprovalGateField). */
export const APPROVAL_GATE_FIELD = {
  LABEL: "Wait for approval before continuing",
  DESCRIPTION:
    "Hold the node's successful output until someone approves it. Downstream steps wait for the approval.",
  INPUT_ID: "node-trigger-approval",
} as const;

/** Start-mode + approval badge labels for the builder and the node drawer —
 *  start mode and approval render as SEPARATE badges (plan §6.4). */
export const TRIGGER_BADGE_LABEL: Record<string, string> = {
  auto: "auto",
  manual: "manual",
  debounced: "debounced",
};

/** The node drawer's trigger heading: the start-mode label plus the approval
 *  gate — `Auto + approval` / `Manual + approval` (plan §6.4). */
export function triggerHeadingLabel(t: {
  type: string;
  wait_for_approval?: boolean;
}): string {
  const base = TRIGGER_TYPES[t.type]?.label ?? t.type;
  return t.wait_for_approval === true
    ? `${base} ${TRIGGER_APPROVAL_LABEL.HEADING_SUFFIX}`
    : base;
}

/** Flow-trigger runtime labels — every template's flows can always be started
 *  manually (task picker) or by a webhook delivery; the declared trigger only
 *  carries the optional schedule (unknown/absent types read as manual). */
export const FLOW_TRIGGER_TYPE: Record<string, string> = {
  manual: "manual / webhook",
  schedule: "schedule",
};
