// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NodeChat from "@/components/flows/panels/components/node/NodeChat";
import {
  NodePanelContext,
  type NodePanelContextValue,
} from "@/components/flows/panels/context";
import type { FlowData, Node } from "@/types/flow";

const { useNodePromptMock, chatPanelMock } = vi.hoisted(() => ({
  useNodePromptMock: vi.fn(),
  chatPanelMock: vi.fn(),
}));

vi.mock("@/hooks/useFlowChat", () => ({ useNodePrompt: useNodePromptMock }));
vi.mock("@/components/flows/panels/hooks/useNodeChatBindings", () => ({
  useNodeChatBindings: () => ({
    busy: false,
    nodeKeysByNodeId: {},
    nodeStatusByNodeId: {},
  }),
}));
vi.mock("@/components/chat/feed/ChatPanel", () => ({
  default: (props: {
    initialDraft?: string;
    placeholder?: string;
    sendLabel: string;
  }) => {
    chatPanelMock(props);
    return (
      <div>
        <input aria-label="Message" placeholder={props.placeholder} defaultValue={props.initialDraft} />
        <button type="button">{props.sendLabel}</button>
      </div>
    );
  },
}));

const node: Node = {
  id: "node-ci",
  nodeKey: "pipeline",
  type: "pipeline",
  status: "pending",
  config: { max_fix_attempts: 0 },
  capabilities: { refinable: true, promptNode: "pipeline", startLabel: "Run pipeline" },
  artifacts: [],
};

const flow: FlowData = {
  id: "flow-ci",
  name: "CI flow",
  status: "active",
  nodes: [node],
  task: {
    key: "DEV-1",
    summary: "CI",
    status: "In Progress",
    issueType: "Story",
    priority: "High",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
};

function context(): NodePanelContextValue {
  return {
    flow,
    node,
    action: vi.fn(),
    actionAsync: vi.fn().mockResolvedValue({}),
    actionPending: false,
    actionError: null,
    resetAction: vi.fn(),
    retryAction: vi.fn(),
    events: [],
    model: "model-x",
    modelChoice: null,
    setModelChoice: vi.fn(),
  };
}

describe("NodeChat Watch Mode", () => {
  beforeEach(() => {
    useNodePromptMock.mockReturnValue({
      data: { prompt: "Fix the failing pipeline", warnings: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    chatPanelMock.mockClear();
  });

  it("offers a CI re-check without prefilling an unused fix prompt", () => {
    render(
      <NodePanelContext.Provider value={context()}>
        <NodeChat />
      </NodePanelContext.Provider>,
    );

    expect(useNodePromptMock).toHaveBeenCalledWith("flow-ci", "pipeline", { enabled: false });
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveAttribute(
      "placeholder",
      "Send to re-check CI; notes do not steer fixes in Watch Mode",
    );
    expect(screen.getByRole("button", { name: "Check CI" })).toBeInTheDocument();
    expect(chatPanelMock).toHaveBeenCalledWith(expect.objectContaining({ initialDraft: undefined }));
  });
});
