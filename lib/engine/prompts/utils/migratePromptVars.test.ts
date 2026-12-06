import { describe, expect, it } from "vitest";

const { PROMPT_VAR_RENAMES, migratePromptVarsText } = await import("./migratePromptVars");

describe("PROMPT_VAR_RENAMES", () => {
  it("covers the doc §3.2 rename table exactly", () => {
    expect(Object.entries(PROMPT_VAR_RENAMES).sort()).toEqual(
      Object.entries({
        ticket: "task.context",
        ticket_type: "task.type",
        ticket_key: "task.key",
        ticket_summary: "task.summary",
        ticket_prd: "task.context",
        dev_instructions: "dev.message",
        guidance: "dev.message",
        feedback: "dev.message",
        context: "plan.context",
        plan: "plan.approved",
        checklist: "plan.checklist",
        branch: "run.branch",
        mode: "run.mode",
        diff: "mr.diff",
        comments: "mr.comments",
        logs: "ci.logs",
        pipelineId: "ci.pipelineId",
        contract: "engine.contract",
        setup_note: "run.setupNote",
      }).sort(),
    );
  });

  it("maps only to dotted canonical names (lowerCamelCase after the dot)", () => {
    for (const next of Object.values(PROMPT_VAR_RENAMES)) {
      expect(next).toMatch(/^[a-z]+(_[a-z0-9]+)?\.[a-z][a-zA-Z0-9]*$/);
    }
  });
});

describe("migratePromptVarsText", () => {
  it("rewrites every old name to its canonical name", () => {
    for (const [oldName, canonical] of Object.entries(PROMPT_VAR_RENAMES)) {
      expect(migratePromptVarsText(`x {{${oldName}}} y`)).toBe(`x {{${canonical}}} y`);
    }
  });

  it("a bare {{instructions}} maps to dev.message by default, run.implementNote for build bodies", () => {
    // review/resolve/plan bodies: the developer's extra focus
    expect(migratePromptVarsText("{{instructions}}")).toBe("{{dev.message}}");
    // build bodies: the engine-computed implementation directive
    expect(migratePromptVarsText("{{instructions}}", { instructionsTo: "run.implementNote" })).toBe(
      "{{run.implementNote}}",
    );
    // the option scopes to the whole call, other tokens are unaffected
    expect(
      migratePromptVarsText("{{ticket}} {{instructions}}", { instructionsTo: "run.implementNote" }),
    ).toBe("{{task.context}} {{run.implementNote}}");
  });

  it("rewrites multiple tokens in one pass", () => {
    expect(migratePromptVarsText("{{ticket}} {{instructions}}")).toBe(
      "{{task.context}} {{dev.message}}",
    );
  });

  it("normalizes inner whitespace away from the rewritten token", () => {
    expect(migratePromptVarsText("{{ dev_instructions }}")).toBe("{{dev.message}}");
    expect(migratePromptVarsText("{{ticket_type}}")).toBe("{{task.type}}");
  });

  it("leaves dotted flow-context refs untouched entirely", () => {
    const text =
      "Task {{task.summary}} on {{task.key}}; output {{nodes.build.output.summary}}; " +
      "secret {{secrets.SLACK_WEBHOOK}}; input {{input.unit.title}}; trigger {{trigger.payload.id}}.";
    expect(migratePromptVarsText(text)).toBeNull();
  });

  it("rewrites the retired {{task.prd}} token to {{task.context}} (exact dotted literal)", () => {
    expect(migratePromptVarsText("PRD: {{task.prd}}")).toBe("PRD: {{task.context}}");
    expect(migratePromptVarsText("PRD: {{ task.prd }}")).toBe("PRD: {{task.context}}");
    // other dotted refs stay untouched
    expect(migratePromptVarsText("{{task.summary}} {{task.prd}}")).toBe(
      "{{task.summary}} {{task.context}}",
    );
    // idempotent
    expect(migratePromptVarsText("PRD: {{task.context}}")).toBeNull();
  });

  it("leaves dotted refs intact in a body that also carries old tokens", () => {
    expect(migratePromptVarsText("{{ticket}} — {{task.summary}}")).toBe(
      "{{task.context}} — {{task.summary}}",
    );
  });

  it("leaves unknown flat tokens untouched", () => {
    expect(migratePromptVarsText("{{unknown_var}} {{ticketId}}")).toBeNull();
  });

  it("leaves prose mentions without braces untouched", () => {
    expect(migratePromptVarsText("fill in dev_instructions below, then add the ticket key")).toBeNull();
  });

  it("returns null for text with no tokens at all", () => {
    expect(migratePromptVarsText("plain body text")).toBeNull();
  });

  it("is idempotent — the second pass finds nothing left to rewrite", () => {
    const once = migratePromptVarsText(
      "Plan: {{plan}}\nChecklist: {{checklist}}\nDiff: {{diff}}\nLogs: {{logs}}\nContract: {{contract}}",
    );
    expect(once).toBe(
      "Plan: {{plan.approved}}\nChecklist: {{plan.checklist}}\nDiff: {{mr.diff}}\nLogs: {{ci.logs}}\nContract: {{engine.contract}}",
    );
    expect(migratePromptVarsText(once as string)).toBeNull();
  });
});
