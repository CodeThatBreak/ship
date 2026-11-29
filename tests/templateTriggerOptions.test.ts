import { describe, expect, it } from "vitest";
import { availableTriggerTypes } from "@/components/templateEditor/constants";

describe("availableTriggerTypes", () => {
  it("hides Approval until the node supports an approval hold", () => {
    expect(availableTriggerTypes(false).map(([value]) => value)).toEqual([
      "auto",
      "manual",
      "debounced",
    ]);
  });

  it("shows Approval for nodes with a real approval hold", () => {
    expect(availableTriggerTypes(true).map(([value]) => value)).toContain("approval");
  });
});
