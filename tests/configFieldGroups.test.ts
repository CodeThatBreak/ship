import { describe, expect, it } from "vitest";
import { NODE_KIND } from "@/constants/nodeKind";
import { groupConfigFields } from "@/components/templateEditor/configFieldGroups";
import { CONFIG_FIELD_GROUP } from "@/components/templateEditor/constants/configFieldGroups";

describe("groupConfigFields", () => {
  it("groups agent settings by purpose in authoring order", () => {
    const fields = [
      "agent_tools",
      "output",
      "mode",
      "model",
      "base_ref",
      "retry_budget",
      "effects",
      "secret_refs",
      "mcp_sources",
      "output_schema",
    ].map((key) => ({ key }));

    const groups = groupConfigFields(NODE_KIND.AGENT, fields);

    expect(groups.map((group) => group.id)).toEqual([
      CONFIG_FIELD_GROUP.EXECUTION,
      CONFIG_FIELD_GROUP.MODEL,
      CONFIG_FIELD_GROUP.OUTPUT,
      CONFIG_FIELD_GROUP.EFFECTS,
      CONFIG_FIELD_GROUP.TOOLS,
    ]);
    expect(groups[0]?.fields.map((field) => field.key)).toEqual([
      "mode",
      "base_ref",
      "retry_budget",
    ]);
    expect(groups[2]?.fields.map((field) => field.key)).toEqual([
      "output",
      "output_schema",
    ]);
  });

  it("groups built-in settings using their catalog key", () => {
    const groups = groupConfigFields("pipeline", [
      { key: "max_fix_attempts" },
      { key: "poll_interval_sec" },
      { key: "gate_timeout_min" },
    ]);

    expect(groups.map((group) => [group.id, group.fields.map((field) => field.key)])).toEqual([
      [CONFIG_FIELD_GROUP.CI_BEHAVIOR, ["poll_interval_sec", "gate_timeout_min"]],
      [CONFIG_FIELD_GROUP.RETRIES, ["max_fix_attempts"]],
    ]);
  });

  it("keeps unknown and newly added fields in a fallback section", () => {
    const groups = groupConfigFields(NODE_KIND.AGENT, [
      { key: "mode" },
      { key: "future_setting" },
    ]);

    expect(groups.map((group) => group.id)).toEqual([
      CONFIG_FIELD_GROUP.EXECUTION,
      CONFIG_FIELD_GROUP.ADDITIONAL,
    ]);
    expect(groups[1]?.fields).toEqual([{ key: "future_setting" }]);
  });

  it("does not invent empty sections", () => {
    expect(groupConfigFields(NODE_KIND.AGENT, [])).toEqual([]);
    expect(groupConfigFields("unknown", [])).toEqual([]);
  });
});
