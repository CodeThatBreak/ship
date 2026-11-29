import { describe, expect, it } from "vitest";
import { cn, jsonEqual } from "./utils";

describe("cn", () => {
  it("merges tailwind classes with last-wins semantics", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});

describe("jsonEqual", () => {
  it("compares JSON-compatible values", () => {
    expect(jsonEqual([{ key: "repo", required: true }], [{ key: "repo", required: true }])).toBe(true);
    expect(jsonEqual({ count: 1 }, { count: 2 })).toBe(false);
  });
});
