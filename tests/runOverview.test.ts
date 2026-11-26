import { describe, expect, it } from "vitest";
import { FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";
import {
  buildRunStats,
  formatCents,
  formatTokenStat,
  nodeDetailOf,
  nodeLabelOf,
  stepToneOf,
} from "@/components/flows/cockpit/utils/runOverview";

const nodeFixture = (overrides: Partial<Node> = {}): Node => ({
  id: "node-1",
  nodeKey: "agent",
  type: "agent",
  status: FLOW_STATUS.PENDING,
  artifacts: [],
  ...overrides,
});

const flowFixture = (overrides: Partial<FlowData> = {}): FlowData => ({
  id: "flow-1",
  name: "Demo flow",
  status: FLOW_STATUS.ACTIVE,
  task: {
    key: "DEMO-1",
    summary: "Demo summary",
    status: "Backlog (Dev)",
    issueType: "Story",
    priority: "High",
    prdText: "Focus on the important tabs.",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [],
  ...overrides,
});

describe("flow run overview", () => {
  it("uses the instance label, template name, then node key", () => {
    expect(nodeLabelOf(nodeFixture({ label: "Agent node" }))).toBe("Agent node");
    expect(nodeLabelOf(nodeFixture({ label: null, templateName: "Agent" }))).toBe("Agent");
    expect(nodeLabelOf(nodeFixture({ label: null, templateName: null }))).toBe("agent");
  });

  it("shows status, latest output version, and output kind", () => {
    const node = nodeFixture({
      status: FLOW_STATUS.DONE,
      config: { output: "markdown" },
      artifacts: [
        { id: "a1", kind: "markdown", version: 2, status: "done", createdAt: "2026-01-01" },
        { id: "a2", kind: "usage", version: 5, status: "done", createdAt: "2026-01-02" },
        { id: "a3", kind: "markdown", version: 5, status: "done", createdAt: "2026-01-03" },
      ],
    });

    expect(nodeDetailOf(node)).toBe("done, v5, markdown");
  });

  it("gives pending steps an explicit empty-state label", () => {
    expect(nodeDetailOf(nodeFixture())).toBe("not started");
  });

  it("maps step statuses to rail tones", () => {
    expect(stepToneOf(FLOW_STATUS.DONE)).toBe("success");
    expect(stepToneOf(FLOW_STATUS.RUNNING)).toBe("info");
    expect(stepToneOf(FLOW_STATUS.AWAITING_APPROVAL)).toBe("warning");
    expect(stepToneOf(FLOW_STATUS.FAILED)).toBe("destructive");
    expect(stepToneOf(FLOW_STATUS.PENDING)).toBe("muted");
  });

  it("rolls up usage and computes average run cost", () => {
    const stats = buildRunStats(
      flowFixture({
        cost: { totalCents: 4, tokens: 100, runCount: 4 },
        usage: {
          runs: 4,
          inputTokens: 1_000_000,
          outputTokens: 500_000,
          cacheTokens: 100_000,
          costCents: 4,
          estimatedRuns: 0,
          models: [],
        },
      }),
    );

    expect(stats).toEqual({
      runCount: 4,
      averageCostCents: 1,
      tokens: 1_600_000,
      spendCents: 4,
    });
  });

  it("falls back to run-row facts when usage artifacts are absent", () => {
    const stats = buildRunStats(
      flowFixture({ cost: { totalCents: 2, tokens: 2_000, runCount: 1 } }),
    );

    expect(stats).toEqual({
      runCount: 1,
      averageCostCents: 2,
      tokens: 2_000,
      spendCents: 2,
    });
  });

  it("formats compact token and fractional-cent facts", () => {
    expect(formatTokenStat(1_600_000)).toBe("1.6M tok");
    expect(formatTokenStat(0)).toBe("0 tok");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(0.4)).toBe("$0.0040");
    expect(formatCents(4)).toBe("$0.04");
  });
});
