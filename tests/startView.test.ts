import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import StartView from "@/components/flows/panels/views/components/StartView";
import { NodePanelContext, type NodePanelContextValue } from "@/components/flows/panels/context";
import { FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";

const node: Node = {
  id: "node-start",
  nodeKey: "start",
  type: "start",
  status: FLOW_STATUS.PENDING,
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

const context: NodePanelContextValue = {
  flow,
  node,
  action: () => undefined,
  actionAsync: async () => undefined,
  actionPending: false,
  actionError: null,
  resetAction: () => undefined,
  retryAction: () => undefined,
  events: [],
  model: "",
  modelChoice: null,
  setModelChoice: () => undefined,
};

describe("StartView prefill", () => {
  it("prefers node input, then stored flow values, while preserving false and zero", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(NodePanelContext.Provider, { value: context }, createElement(StartView)),
      ),
    );

    expect(html).toContain('aria-label="Hello"');
    expect(html).toContain('value="node hello"');
    expect(html).toContain('aria-label="Stored"');
    expect(html).toContain('value="flow stored"');
    expect(html).toContain('aria-label="Count"');
    expect(html).toContain('value="0"');
    expect(html).toContain('aria-label="Enabled"');
    expect(html).toContain('aria-checked="false"');
  });
});
