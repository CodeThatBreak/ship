// @vitest-environment jsdom

import "@/tests/setupDom";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import StartView from "@/components/flows/panels/views/components/startView/StartView";
import { NodePanelContext, type NodePanelContextValue } from "@/components/flows/panels/context";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";

const node: Node = {
  id: "node-start",
  nodeKey: "start",
  type: "start",
  status: FLOW_STATUS.PENDING,
  trigger: { type: "manual", waitForApproval: false },
  config: {
    contract: [
      { key: "hello", label: "Hello", type: "string", required: true, default: "default hello" },
      { key: "stored", label: "Stored", type: "string", required: false, default: "default stored" },
      { key: "count", label: "Count", type: "number", required: false, default: 9 },
      { key: "enabled", label: "Enabled", type: "boolean", required: false, default: true },
    ],
  },
  input: { hello: "node hello", count: 0, enabled: false, prompt: "ignored", model: "ignored" },
  artifacts: [],
};

const flow: FlowData = {
  id: "flow-1",
  name: "Start flow",
  status: FLOW_STATUS.RUNNING,
  startValues: { hello: "flow hello", stored: "flow stored", count: 4, enabled: true },
  task: {
    key: "DEV-1",
    summary: "Start values",
    status: "open",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [node],
};

describe("StartView prefill", () => {
  it("starts directly with node input, then stored flow values, preserving false and zero", async () => {
    const actionAsync = vi.fn().mockResolvedValue(undefined);
    const context: NodePanelContextValue = {
      flow,
      node,
      action: () => undefined,
      actionAsync,
      actionPending: false,
      actionError: null,
      resetAction: () => undefined,
      retryAction: () => undefined,
      events: [],
      model: "",
      modelChoice: null,
      setModelChoice: () => undefined,
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(NodePanelContext.Provider, { value: context }, createElement(StartView)),
      ),
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start with values" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
        nodeKey: "start",
        input: {
          hello: "node hello",
          stored: "flow stored",
          count: 0,
          enabled: false,
        },
      }),
    );
  });
});
