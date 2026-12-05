import { describe, expect, it, vi } from "vitest";

import type { FeedEvent } from "@/lib/groupEvents";
import { useBuildView } from "@/components/flows/panels/views/components/build/hooks/useBuildView";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import { FLOW_EVENT_TYPE } from "@/constants/events";
import { ARTIFACT_KIND } from "@/components/flows/panels/artifacts/constants/artifactKinds";
import type { FlowData, Node } from "@/types/flow";

const flow = (overrides: Partial<FlowData> = {}): FlowData => ({
  id: "flow-1",
  name: "Build flow",
  status: FLOW_STATUS.ACTIVE,
  task: {
    key: "DEV-1",
    summary: "Build",
    status: "open",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [],
  ...overrides,
});

const node = (overrides: Partial<Node> = {}): Node => ({
  id: "node-1",
  nodeKey: "build",
  type: "build",
  status: FLOW_STATUS.AWAITING_APPROVAL,
  artifacts: [],
  ...overrides,
});

const NO_EVENTS: FeedEvent[] = [];

describe("useBuildView — the build footer's derived state", () => {
  it("the approve affordance dispatches the generic approve_node with the build's nodeKey", () => {
    const action = vi.fn();
    const model = useBuildView(flow(), node(), action, NO_EVENTS);

    expect(model.canApprove).toBe(true);
    model.approve();
    expect(action).toHaveBeenCalledWith(FLOW_ACTION.APPROVE_NODE, { nodeKey: "build" });
  });

  it("approval off shows no approve affordance — the node's status owns the button", () => {
    const model = useBuildView(flow(), node({ status: FLOW_STATUS.DONE }), vi.fn(), NO_EVENTS);

    expect(model.canApprove).toBe(false);
  });

  it("MR creation is busy while held post-acceptance with no MR yet", () => {
    const model = useBuildView(flow(), node({ status: FLOW_STATUS.APPROVED }), vi.fn(), NO_EVENTS);

    expect(model.creatingMr).toBe(true);
  });

  it("recognizes the approval-off AUTOMATIC path: node done + no MR yet = creating the MR", () => {
    const model = useBuildView(flow(), node({ status: FLOW_STATUS.DONE }), vi.fn(), NO_EVENTS);

    expect(model.creatingMr).toBe(true);
    expect(model.canApprove).toBe(false);
  });

  it("a done node with its MR created is neither busy nor an approval hold", () => {
    const model = useBuildView(
      flow({ mrUrl: "https://gitlab/mr" }),
      node({ status: FLOW_STATUS.DONE }),
      vi.fn(),
      NO_EVENTS,
    );

    expect(model.creatingMr).toBe(false);
    expect(model.canApprove).toBe(false);
  });

  it("a failed node surfaces no approval prompt — the failure notice owns the retry", () => {
    const mrFailed: FeedEvent = {
      id: "evt-1",
      flowId: "flow-1",
      nodeId: "node-1",
      type: FLOW_EVENT_TYPE.MR_FAILED,
      message: "MR creation failed",
      data: {},
      createdAt: new Date().toISOString(),
    };
    const model = useBuildView(flow(), node({ status: FLOW_STATUS.FAILED }), vi.fn(), [
      mrFailed,
    ]);

    expect(model.failed).toBe(true);
    expect(model.canApprove).toBe(false);
  });
});

describe("useBuildView — the pending never-run state (G2)", () => {
  it("a pending build with no output and no diff artifact can be started", () => {
    const model = useBuildView(flow(), node({ status: FLOW_STATUS.PENDING }), vi.fn(), NO_EVENTS);

    expect(model.canStartBuild).toBe(true);
  });

  it("a running build is past the start affordance", () => {
    const model = useBuildView(flow(), node({ status: FLOW_STATUS.RUNNING }), vi.fn(), NO_EVENTS);

    expect(model.canStartBuild).toBe(false);
  });

  it("a pending build that already published output has run once", () => {
    const model = useBuildView(
      flow(),
      node({ status: FLOW_STATUS.PENDING, output: { branch: "feature/x", latestArtifact: "a1" } }),
      vi.fn(),
      NO_EVENTS,
    );

    expect(model.canStartBuild).toBe(false);
  });

  it("a pending build with a diff artifact attached has run once", () => {
    const model = useBuildView(
      flow(),
      node({
        status: FLOW_STATUS.PENDING,
        artifacts: [
          {
            id: "artifact-1",
            kind: ARTIFACT_KIND.DIFF,
            version: 1,
            status: "done",
            createdAt: new Date().toISOString(),
          },
        ],
      }),
      vi.fn(),
      NO_EVENTS,
    );

    expect(model.canStartBuild).toBe(false);
  });

  it.each([
    FLOW_STATUS.AWAITING_APPROVAL,
    FLOW_STATUS.APPROVED,
    FLOW_STATUS.DONE,
    FLOW_STATUS.FAILED,
    FLOW_STATUS.WAITING,
  ])("keeps the start affordance hidden for %s", (status) => {
    const model = useBuildView(flow(), node({ status }), vi.fn(), NO_EVENTS);
    expect(model.canStartBuild).toBe(false);
  });
});
