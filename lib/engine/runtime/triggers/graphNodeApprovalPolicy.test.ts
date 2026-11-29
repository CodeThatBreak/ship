import { describe, expect, it } from "vitest";
import type { TemplateGraph, TemplateNodeSpec } from "../../types/template";
import { GraphNodeApprovalPolicy } from "./graphNodeApprovalPolicy";

/** A stored/editor trigger payload as a row or frozen snapshot would carry it
 *  (cast through unknown — frozen graphs are not re-validated on hydrate). */
const spec = (key: string, trigger: unknown): TemplateNodeSpec => ({
  key,
  defKey: key,
  nodeTemplateId: `nt_${key}`,
  catalogKind: "builtin",
  label: key,
  joinMode: "all",
  config: {},
  trigger: trigger as TemplateNodeSpec["trigger"],
  inputMap: {},
});

const graphOf = (...specs: TemplateNodeSpec[]): TemplateGraph => ({
  templateId: "tpl_x",
  version: 1,
  flowTrigger: { type: "manual" },
  nodes: specs,
  edges: [],
  byKey: new Map(specs.map((s) => [s.key, s])),
});

const policyOver = (graph: TemplateGraph | null): GraphNodeApprovalPolicy =>
  new GraphNodeApprovalPolicy({ graphForFlow: async () => graph });

describe("GraphNodeApprovalPolicy", () => {
  it("holds when the node's trigger sets wait_for_approval", async () => {
    const policy = policyOver(graphOf(spec("review", { type: "auto", wait_for_approval: true })));
    await expect(policy.requiresApproval("flow_1", "review")).resolves.toBe(true);
  });

  it("fails loudly on the removed legacy approval type (unmigrated frozen snapshot)", async () => {
    const policy = policyOver(graphOf(spec("plan", { type: "approval" })));
    await expect(policy.requiresApproval("flow_1", "plan")).rejects.toThrow(/unknown node trigger type "approval"/);
  });

  it("accepts the camelCase waitForApproval spelling of frozen snapshots", async () => {
    const policy = policyOver(graphOf(spec("build", { type: "auto", waitForApproval: true })));
    await expect(policy.requiresApproval("flow_1", "build")).resolves.toBe(true);
  });

  it("does not hold without the approval gate", async () => {
    const policy = policyOver(
      graphOf(
        spec("start", { type: "auto" }),
        spec("http", { type: "manual" }),
        spec("pipeline", { type: "debounced", minutes: 1, wait_for: "comments" }),
      ),
    );
    await expect(policy.requiresApproval("flow_1", "start")).resolves.toBe(false);
    await expect(policy.requiresApproval("flow_1", "http")).resolves.toBe(false);
    await expect(policy.requiresApproval("flow_1", "pipeline")).resolves.toBe(false);
  });

  it("answers false for an unknown nodeKey (fail-closed, like the deleted declarativeHoldsForApproval)", async () => {
    const policy = policyOver(graphOf(spec("plan", { type: "auto", wait_for_approval: true })));
    await expect(policy.requiresApproval("flow_1", "no_such_node")).resolves.toBe(false);
  });

  it("answers false when the flow has no graph", async () => {
    const policy = policyOver(null);
    await expect(policy.requiresApproval("flow_1", "plan")).resolves.toBe(false);
  });
});
