import { describe, expect, it } from "vitest";

import { startModeChange } from "@/components/templateEditor/components/configurator/components/startModeChange";
import type { EditorNode } from "@/components/templateEditor/types";

type DraftTrigger = EditorNode["trigger"];

describe("startModeChange — the Trigger tab's start-mode patch (plan §6.1)", () => {
  it("switching to Debounced clears the approval gate", () => {
    const t: DraftTrigger = { type: "auto", wait_for_approval: true };
    const patch = startModeChange(t, "debounced", []);

    expect(patch.trigger).toEqual({ type: "debounced", wait_for: undefined, wait_for_approval: undefined });
    expect(patch.contract).toBeUndefined();
  });

  it("switching to Manual keeps the approval gate and drops the wait (wait_for is Auto-only)", () => {
    const t: DraftTrigger = { type: "auto", wait_for: "webhook", wait_for_approval: true };
    const patch = startModeChange(t, "manual", []);

    expect(patch.trigger).toEqual({
      type: "manual",
      wait_for: undefined,
      wait_for_approval: true,
    });
  });

  it("switching to Manual drops the wait and leaves the contract fields untouched", () => {
    const t: DraftTrigger = { type: "auto", wait_for: "webhook" };
    const fields = [
      { key: "payload", required: true },
      { key: "unrelated", required: false, default: "keep" },
    ];
    const patch = startModeChange(t, "manual", fields as never);

    expect(patch.trigger).toEqual({ type: "manual", wait_for: undefined });
    // the authorable wait sources (webhook / timer) publish no enforced
    // run-context field — the contract rows pass through unchanged
    expect(patch.contract).toBeUndefined();
  });

  it("switching to Auto keeps the wait_for and the approval flag untouched", () => {
    const t: DraftTrigger = { type: "manual", wait_for_approval: false };
    const patch = startModeChange(t, "auto", []);

    expect(patch.trigger).toEqual({ type: "auto", wait_for: undefined, wait_for_approval: false });
  });
});
