import { describe, expect, it } from "vitest";
import type { LintProblem } from "@/types/templateLint";
import { lintPipelineConfig } from "./lintPipelineConfig";
import { lintTemplate } from "./templateLint";

describe("lintPipelineConfig", () => {
  it("accepts defaults and valid instance overrides", () => {
    const problems: LintProblem[] = [];
    lintPipelineConfig("ci", { max_fix_attempts: 0, poll_interval_sec: 5 }, {}, problems);
    expect(problems).toEqual([]);
  });

  it("reports the invalid field on the node", () => {
    const problems: LintProblem[] = [];
    lintPipelineConfig("ci", { poll_interval_sec: 0 }, {}, problems);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      where: 'node "ci" config.poll_interval_sec',
      nodeKey: "ci",
    });
  });

  it("lets the instance override the definition before validation", () => {
    const problems: LintProblem[] = [];
    lintPipelineConfig("ci", { poll_interval_sec: 10 }, { poll_interval_sec: 0 }, problems);
    expect(problems).toEqual([]);
  });

  it("runs through the template lint orchestrator for built-in pipeline nodes", async () => {
    const result = await lintTemplate(
      [{ key: "ci", nodeTemplateId: "nt_pipeline", inputMap: {}, config: { poll_interval_sec: 0 } }],
      [],
      {
        nt_pipeline: {
          kind: "builtin",
          key: "pipeline",
          config: {},
          isBuiltin: true,
        },
      },
    );

    expect(result.error).toContain('node "ci" config.poll_interval_sec');
    expect(result.problems[0]?.nodeKey).toBe("ci");
  });
});
