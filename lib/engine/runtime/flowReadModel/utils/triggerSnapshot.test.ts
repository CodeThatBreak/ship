import { describe, expect, it } from "vitest";

import { triggerSnapshotOf } from "./triggerSnapshot";

describe("triggerSnapshotOf — the read model's client trigger shape", () => {
  it("normalizes through the canonical parser (camelCase runtime shape)", () => {
    expect(triggerSnapshotOf({ type: "manual", wait_for_approval: true })).toEqual({
      type: "manual",
      waitForApproval: true,
    });
    expect(triggerSnapshotOf({ type: "debounced", minutes: 5, wait_for: "comments" })).toEqual({
      type: "debounced",
      waitForApproval: false,
      minutes: 5,
      waitFor: "comments",
    });
  });

  it("accepts the drifted camelCase keys from a snapshotted graph", () => {
    expect(triggerSnapshotOf({ type: "auto", waitForApproval: true, waitFor: "timer", minutes: 3 })).toEqual({
      type: "auto",
      waitForApproval: true,
      waitFor: "timer",
      minutes: 3,
    });
  });

  it("absent approval flag reads as off", () => {
    expect(triggerSnapshotOf({ type: "auto" })).toEqual({ type: "auto", waitForApproval: false });
  });

  it("returns undefined for a missing or non-mapping trigger", () => {
    expect(triggerSnapshotOf(undefined)).toBeUndefined();
    expect(triggerSnapshotOf(null)).toBeUndefined();
    expect(triggerSnapshotOf("manual")).toBeUndefined();
    expect(triggerSnapshotOf(["manual"])).toBeUndefined();
  });

  it("a stored trigger the parser rejects projects tolerantly instead of failing the snapshot", () => {
    // debounced + approval is rejected by the parser (never written by the
    // current save path) — the read path keeps the node's type and gate
    // rather than erroring the whole flow page
    expect(triggerSnapshotOf({ type: "debounced", wait_for_approval: true, minutes: 2 })).toEqual({
      type: "debounced",
      waitForApproval: true,
      minutes: 2,
    });
    expect(triggerSnapshotOf({ type: "approval" })).toEqual({ type: "approval", waitForApproval: false });
  });
});
