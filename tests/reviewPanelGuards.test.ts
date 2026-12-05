import { describe, expect, it } from "vitest";

import { hasMrCoverage, hasResolveNode } from "@/components/flows/panels/views/utils/reviewPanelGuards";
import type { BranchRow, FlowData, Node } from "@/types/flow";

const task = {
  key: "DEV-1",
  summary: "Review",
  status: "open",
  issueType: "task",
  priority: "medium",
  prdText: "",
  figmaUrls: [],
  externalUrl: "",
};

const flow = (overrides: Partial<FlowData> = {}): FlowData => ({
  id: "flow-1",
  name: "Review flow",
  status: "active",
  task,
  nodes: [],
  ...overrides,
});

const branch = (mrIid: number | undefined): BranchRow => ({
  id: "branch-1",
  flowId: "flow-1",
  name: "feat/one",
  status: "done",
  mrIid,
  order: 0,
});

const nodeOfType = (type: string): Node => ({
  id: "node-1",
  nodeKey: type,
  type,
  status: "done",
  artifacts: [],
});

describe("hasMrCoverage — the review inbox's polling gate", () => {
  it("a flow with no MR anywhere has no coverage", () => {
    expect(hasMrCoverage(flow({ branches: [] }))).toBe(false);
  });

  it("the flow-level MR alone covers the inbox", () => {
    expect(hasMrCoverage(flow({ mrIid: 7, branches: [] }))).toBe(true);
  });

  it("an adopted branch fact with an MR covers the inbox without a flow-level MR", () => {
    expect(hasMrCoverage(flow({ branches: [branch(3)] }))).toBe(true);
  });

  it("branch facts without MRs do not cover the inbox", () => {
    expect(hasMrCoverage(flow({ branches: [branch(undefined), branch(undefined)] }))).toBe(false);
  });
});

describe("hasResolveNode — the review footer's chain affordance guard", () => {
  it("a flow with a resolve node shows the chain affordance", () => {
    expect(hasResolveNode(flow({ nodes: [nodeOfType("review"), nodeOfType("resolve")] }))).toBe(true);
  });

  it("a review-only template has no resolve affordance", () => {
    expect(hasResolveNode(flow({ nodes: [nodeOfType("review")] }))).toBe(false);
  });

  it("an empty graph has no resolve affordance", () => {
    expect(hasResolveNode(flow())).toBe(false);
  });
});
