/**
 * `appendRunBlock` — the one seam run-time blocks ride into an assembled
 * prompt (prompt-mechanism.md §3.4): the SAME normalization PromptLibrary
 * applies to every assembled block, so preview and run stay byte-identical
 * and appended text never leaves double blank runs.
 */
import { describe, expect, it } from "vitest";

const { appendRunBlock } = await import("./promptBlocks");

describe("appendRunBlock", () => {
  it("joins the prompt and block with one blank line", () => {
    expect(appendRunBlock("body text", "## Block")).toBe("body text\n\n## Block");
  });

  it("trims the joined text's outer edges (per-part trimming is the caller's job)", () => {
    expect(appendRunBlock("  body  ", "  ## Block  ")).toBe("body  \n\n  ## Block");
    expect(appendRunBlock("\n\nbody", "## Block\n\n")).toBe("body\n\n## Block");
  });

  it("collapses multi-blank runs the assembled blocks would never carry", () => {
    expect(appendRunBlock("a\n\n\n\nb", "c\n\n\n\nd")).toBe("a\n\nb\n\nc\n\nd");
  });

  it("an empty block leaves the prompt unchanged (normalization is idempotent on an assembled prompt)", () => {
    expect(appendRunBlock("body text", "")).toBe("body text");
    expect(appendRunBlock("body text\n\nwith a blank", "")).toBe("body text\n\nwith a blank");
  });
});
