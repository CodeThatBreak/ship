import { describe, expect, it } from "vitest";
import { prompts } from "./promptLibrary";

describe("prompt assembly", () => {
  it("renders the developer message exactly once (body placeholder, never duplicated)", () => {
    const reviewFinal = prompts.resolve("review", {
      "task.key": "T-1",
      "task.type": "bug",
      "task.summary": "SUMMARY-BLOCK",
      "task.context": "CONTEXT-BLOCK",
      "dev.message": "INSTRUCTIONS-BODY",
      "mr.diff": "DIFF-BLOCK",
    });
    expect((reviewFinal.match(/INSTRUCTIONS-BODY/g) ?? []).length).toBe(1);
    // the role framing moved from the locked contract into the editable body
    // (matching resolve's pattern) — the body opens with it
    expect(
      reviewFinal.startsWith(
        "You are a senior engineer reviewing a merge request for bug T-1.\n\nINSTRUCTIONS-BODY",
      ),
    ).toBe(true);
  });

  it("build verbatim overrides ride through untouched", () => {
    const buildFinal = prompts.resolve("build", {}, "MY-VERBATIM-OVERRIDE");
    expect(buildFinal).toBe("MY-VERBATIM-OVERRIDE");
  });

  it("dotted canonical vars render in the body and inside locked blocks", () => {
    const pipelineFinal = prompts.resolve("pipeline_fix", {
      "dev.message": "DEV-MESSAGE",
      "run.branch": "RUN-BRANCH",
      "ci.pipelineId": "42",
      "ci.logs": "CI-LOGS",
    });
    expect(pipelineFinal).toContain("DEV-MESSAGE");
    expect(pipelineFinal).toContain("The CI/CD pipeline #42 failed on branch RUN-BRANCH.");
    expect(pipelineFinal).toContain("Failed job logs:\nCI-LOGS");
  });
});
