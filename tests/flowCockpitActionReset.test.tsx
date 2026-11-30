// @vitest-environment jsdom

import "@/tests/setupDom";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FlowCockpit from "@/components/flows/cockpit/FlowCockpit";
import type { FlowData, Node } from "@/types/flow";

const { resetAction } = vi.hoisted(() => ({ resetAction: vi.fn() }));

vi.mock("@/components/flows/mutations/useFlowMutation", () => ({
  useFlowMutation: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(async () => ({})),
    reset: resetAction,
    variables: null,
    isPending: false,
    error: null,
  }),
}));

vi.mock("@/components/flows/cockpit/hooks/useFlowData", () => ({
  useFlowData: (_flowId: string, initialFlow: FlowData) => ({
    data: initialFlow,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/components/flows/cockpit/hooks/useFlowEvents", () => ({
  useFlowEvents: () => ({ events: [], caughtUp: false }),
}));

vi.mock("@/components/flows/components/flowHeader/FlowHeader", () => ({ default: () => null }));
vi.mock("@/components/flows/workflowGraph/WorkflowGraph", () => ({
  default: ({ nodes, onSelect }: { nodes: Node[]; onSelect: (nodeKey: string) => void }) => (
    <div>
      {nodes.map((node) => (
        <button key={node.nodeKey} type="button" onClick={() => onSelect(node.nodeKey)}>
          Select {node.nodeKey}
        </button>
      ))}
    </div>
  ),
}));
vi.mock("@/components/flows/panels/components/node/NodePanel", () => ({
  default: ({ node }: { node: Node }) => <div data-testid="selected-node">{node.nodeKey}</div>,
}));

const makeNode = (nodeKey: string): Node => ({
  id: `id-${nodeKey}`,
  nodeKey,
  type: "pipeline",
  status: nodeKey === "first" ? "done" : "failed",
  artifacts: [],
});

const flow: FlowData = {
  id: "flow-cockpit",
  name: "Cockpit",
  status: "active",
  nodes: [makeNode("first"), makeNode("second")],
  task: {
    key: "COCKPIT-1",
    summary: "Cockpit",
    status: "open",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
};

beforeEach(() => resetAction.mockReset());

describe("FlowCockpit node selection", () => {
  it("resets the previous node's mutation when another node is selected", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <FlowCockpit flowId={flow.id} initialFlow={flow} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("selected-node")).toHaveTextContent("first");
    fireEvent.click(screen.getByRole("button", { name: "Select second" }));

    expect(resetAction).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("selected-node")).toHaveTextContent("second");
  });

  it("does not reset mutation state when the already-selected node is selected again", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <FlowCockpit flowId={flow.id} initialFlow={flow} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Select first" }));

    expect(resetAction).not.toHaveBeenCalled();
  });
});
