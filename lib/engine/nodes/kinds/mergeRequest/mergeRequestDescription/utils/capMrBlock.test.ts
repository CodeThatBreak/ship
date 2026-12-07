/**
 * The MR body's cap helper: bounded exactly as promised, and loud about the
 * cut. The composer budgets several capped blocks into one description, so
 * "never exceeds cap" is a contract other code relies on — not a nicety.
 */
import { describe, expect, it } from "vitest";

import { MR_TRUNCATION_NOTE_PREFIX } from "../constants/mrDescription";
import { capMrBlock, neutraliseClosingKeywords, stripDescriptionMarkers } from "./capMrBlock";

describe("capMrBlock", () => {
  it("returns short text untouched", () => {
    expect(capMrBlock("short body", 100)).toBe("short body");
  });

  it("returns text of exactly the cap untouched", () => {
    expect(capMrBlock("x".repeat(50), 50)).toBe("x".repeat(50));
  });

  it("never exceeds the cap and marks the cut", () => {
    const capped = capMrBlock("x".repeat(500), 100);
    expect(capped.length).toBeLessThanOrEqual(100);
    expect(capped).toContain(MR_TRUNCATION_NOTE_PREFIX);
    expect(capped).toContain("of 500 characters]");
  });

  it("reports the characters it actually kept", () => {
    const capped = capMrBlock("a".repeat(500), 100);
    const kept = capped.split("\n\n")[0] ?? "";
    expect(capped).toContain(`${MR_TRUNCATION_NOTE_PREFIX}${kept.length} of 500 characters]`);
  });

  it("stays within the cap even when the note's digit width grows", () => {
    for (const cap of [40, 41, 99, 100, 101, 1000]) {
      const capped = capMrBlock("q".repeat(50_000), cap);
      expect(capped.length).toBeLessThanOrEqual(cap);
    }
  });
});

describe("neutraliseClosingKeywords", () => {
  it("escapes the closing keywords that would auto-close issues", () => {
    expect(neutraliseClosingKeywords("Closes #12")).toBe("\\Closes #12");
    expect(neutraliseClosingKeywords("fixed #7")).toBe("\\fixed #7");
    expect(neutraliseClosingKeywords("resolves other/repo#9")).toBe("\\resolves other/repo#9");
  });

  it("leaves prose that mentions the words without an issue reference alone", () => {
    expect(neutraliseClosingKeywords("closes the loop on auth")).toBe("closes the loop on auth");
  });
});

describe("stripDescriptionMarkers", () => {
  it("removes both fence markers from quoted content", () => {
    const text = "a <!-- devflow:summary:begin --> b <!-- devflow:summary:end --> c";
    expect(stripDescriptionMarkers(text)).toBe("a  b  c");
  });

  it("ignores unrelated comments", () => {
    expect(stripDescriptionMarkers("<!-- note -->")).toBe("<!-- note -->");
  });
});
