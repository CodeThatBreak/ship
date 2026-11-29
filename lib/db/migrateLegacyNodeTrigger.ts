import "server-only";

/**
 * The data-migration mapping SPEC (node-trigger-approval-split plan §8): the
 * pure function the `node_trigger_approval_gate` SQL migration mirrors for
 * rewriting every stored node trigger into the canonical contract. The SQL is
 * the writer (Prisma migrations are SQL); this helper is the unit-tested
 * statement of the mapping — totality and idempotence are pinned here.
 *
 * Mapping:
 * - `{type:"approval", ...}` → `{type:"auto", wait_for_approval:true, ...}`
 *   (any node kind; `minutes`/`wait_for` preserved — the legacy type behaved
 *   like auto + hold).
 * - Plan/Build nodes (the `nt_plan`/`nt_build` node templates) with an
 *   auto/manual trigger gain `wait_for_approval: true` — they held for
 *   approval unconditionally before the split.
 * - Precedence rule: a DEBOUNCED Plan/Build keeps `debounced` and DROPS the
 *   approval flag (debounced + approval is rejected by the canonical parser;
 *   no hold existed for them before the split).
 * - Anything else passes through untouched. The function never emits a
 *   trigger the parser rejects.
 */

/** The node-template ids the approval-flag rule targets (the builtin plan and
 *  build templates — see `lib/db/templateSeeder.ts`). */
export const APPROVAL_FLAG_NODE_TEMPLATES: readonly string[] = ["nt_plan", "nt_build"];

export interface LegacyTriggerMigration {
  /** The rewritten trigger — write this object verbatim. */
  trigger: Record<string, unknown>;
  /** True when a debounced Plan/Build dropped the approval flag (the §8
   *  precedence rule — callers log the template/node). */
  approvalDropped: boolean;
}

/** The migrated trigger for one stored node-trigger payload, or null when the
 *  payload is already canonical (the migration is idempotent) or is not a
 *  mapping (garbage passes through — the canonical parser rejects it loudly
 *  elsewhere; the migration never "fixes" it into a valid shape). */
export const migrateLegacyNodeTrigger = (
  raw: unknown,
  planOrBuild: boolean,
): LegacyTriggerMigration | null => {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const trigger = { ...(raw as Record<string, unknown>) };
  const type = trigger.type;

  // rule 1: the removed approval start mode — any kind
  if (type === "approval") {
    return {
      trigger: { ...trigger, type: "auto", wait_for_approval: true },
      approvalDropped: false,
    };
  }

  // rule 2 + 3: behavior preservation for plan/build
  if (planOrBuild) {
    if (type === "auto" || type === "manual") {
      if (trigger.wait_for_approval === true) return null;
      return { trigger: { ...trigger, wait_for_approval: true }, approvalDropped: false };
    }
    if (type === "debounced" && "wait_for_approval" in trigger) {
      const { wait_for_approval: _dropped, ...rest } = trigger;
      void _dropped;
      return { trigger: rest, approvalDropped: true };
    }
  }

  return null;
};

/** Whether a flow-template node spec targets the plan/build flag rule. */
export const isPlanOrBuildNodeTemplate = (nodeTemplateId: unknown): boolean =>
  typeof nodeTemplateId === "string" &&
  (APPROVAL_FLAG_NODE_TEMPLATES as readonly string[]).includes(nodeTemplateId);
