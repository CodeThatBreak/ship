import { describe, expect, it } from "vitest";
import { lintTemplate } from "./templateLint";
import { lintNodeTrigger } from "./lintNodeTrigger";

describe("template-lint — node triggers", () => {
  it("flags unknown wait_for sources", () => {
    const problems: Parameters<typeof lintNodeTrigger>[2] = [];
    lintNodeTrigger('node "pipeline"', { type: "auto", waitFor: "gitlab_pipeline" }, problems, "pipeline");
    expect(problems.some((p) => /unknown wait_for/.test(p.message))).toBe(true);
  });

  it("rejects approval triggers for built-in nodes without an approval hold", async () => {
    const lint = await lintTemplate(
      [{
        key: "pipeline",
        nodeTemplateId: "nt_pipeline",
        inputMap: {},
        config: {},
        trigger: { type: "approval" },
      }],
      [],
      { nt_pipeline: { kind: "builtin", config: {}, key: "pipeline", isBuiltin: true } },
    );
    expect(lint.error).toMatch(/approval trigger is not supported/);
  });

  it("flags unknown trigger types", async () => {
    const lint = await lintTemplate(
      [{
        key: "plan",
        nodeTemplateId: "nt_plan",
        inputMap: {},
        config: {},
        trigger: { type: "webhook" },
      }],
      [],
      { nt_plan: { kind: "builtin", config: {}, key: "plan", isBuiltin: true } },
    );
    expect(lint.error).toMatch(/unknown node trigger type/);
  });
});
