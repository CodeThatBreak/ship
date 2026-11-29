import { describe, expect, it } from "vitest";

import {
  isPlanOrBuildNodeTemplate,
  migrateLegacyNodeTrigger,
} from "./migrateLegacyNodeTrigger";

/**
 * The unit-tested spec of the `node_trigger_approval_gate` SQL migration
 * (node-trigger-approval-split plan §8): the mapping must be TOTAL (it never
 * emits a trigger the canonical parser rejects) and IDEMPOTENT (re-running
 * changes nothing).
 */
describe("migrateLegacyNodeTrigger — the approval-gate migration spec", () => {
  it("rewrites the removed approval start mode to auto + the gate (any kind)", () => {
    expect(migrateLegacyNodeTrigger({ type: "approval" }, false)).toEqual({
      trigger: { type: "auto", wait_for_approval: true },
      approvalDropped: false,
    });
  });

  it("preserves minutes and wait_for through the approval rewrite", () => {
    expect(
      migrateLegacyNodeTrigger(
        { type: "approval", minutes: 3, wait_for: "comments" },
        false,
      ),
    ).toEqual({
      trigger: { type: "auto", wait_for_approval: true, minutes: 3, wait_for: "comments" },
      approvalDropped: false,
    });
  });

  it("forces the gate on for plan/build auto and manual triggers", () => {
    expect(migrateLegacyNodeTrigger({ type: "auto" }, true)).toEqual({
      trigger: { type: "auto", wait_for_approval: true },
      approvalDropped: false,
    });
    expect(migrateLegacyNodeTrigger({ type: "manual" }, true)).toEqual({
      trigger: { type: "manual", wait_for_approval: true },
      approvalDropped: false,
    });
  });

  it("leaves non plan/build auto/manual triggers untouched", () => {
    expect(migrateLegacyNodeTrigger({ type: "auto" }, false)).toBeNull();
    expect(migrateLegacyNodeTrigger({ type: "manual" }, false)).toBeNull();
  });

  it("applies the debounced precedence rule for plan/build: keep debounced, drop the flag", () => {
    expect(
      migrateLegacyNodeTrigger(
        { type: "debounced", minutes: 10, wait_for: "comments", wait_for_approval: true },
        true,
      ),
    ).toEqual({
      trigger: { type: "debounced", minutes: 10, wait_for: "comments" },
      approvalDropped: true,
    });
  });

  it("leaves a debounced plan/build without a flag untouched (no drop to report)", () => {
    expect(
      migrateLegacyNodeTrigger({ type: "debounced", minutes: 5 }, true),
    ).toBeNull();
    expect(migrateLegacyNodeTrigger({ type: "debounced", minutes: 5 }, false)).toBeNull();
  });

  it("is idempotent — migrating an already-migrated trigger changes nothing", () => {
    const once = migrateLegacyNodeTrigger({ type: "approval", minutes: 2 }, true);
    expect(once).not.toBeNull();
    if (!once) throw new Error("unreachable");
    expect(migrateLegacyNodeTrigger(once.trigger, true)).toBeNull();
    expect(migrateLegacyNodeTrigger(once.trigger, false)).toBeNull();
  });

  it("never touches unknown/garbage payloads (the parser rejects them loudly)", () => {
    expect(migrateLegacyNodeTrigger({ type: "webhook" }, true)).toBeNull();
    expect(migrateLegacyNodeTrigger("auto", true)).toBeNull();
    expect(migrateLegacyNodeTrigger(null, true)).toBeNull();
  });

  it("targets exactly the plan and build node templates", () => {
    expect(isPlanOrBuildNodeTemplate("nt_plan")).toBe(true);
    expect(isPlanOrBuildNodeTemplate("nt_build")).toBe(true);
    expect(isPlanOrBuildNodeTemplate("nt_pipeline")).toBe(false);
    expect(isPlanOrBuildNodeTemplate(undefined)).toBe(false);
  });
});
