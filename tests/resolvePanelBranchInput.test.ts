/**
 * Phase 4 (UI half) — the resolve panel's optional branch entry point. The
 * footer grows a monospace input ("branch with an open MR") so a cold
 * standalone flow can target a branch other than the flow-level MR; an empty
 * input resolves exactly as before (the engine-side `branch` passthrough is
 * pinned by `tests/engine-overhaul/resolveBranchAction.test.ts`). Rendered
 * states only, per the repo's static-markup UI-test convention.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import ResolveView from "@/components/flows/panels/views/components/ResolveView";
import { NodePanelContext, type NodePanelContextValue } from "@/components/flows/panels/context";
import { FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";

const node: Node = {
  id: "node-1",
  nodeKey: "resolve",
  type: "resolve",
  status: FLOW_STATUS.DONE,
  artifacts: [],
};

const flow: FlowData = {
  id: "flow-1",
  name: "Resolve flow",
  status: "running",
  mrUrl: "https://git.example.com/o/r/-/merge_requests/1",
  branches: [],
  task: {
    key: "REL-1",
    summary: "Resolve",
    status: "done",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [node],
};

const contextFor = (overrides: Partial<NodePanelContextValue> = {}): NodePanelContextValue => ({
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
  ...overrides,
});

const renderPanel = (context: NodePanelContextValue): string => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(NodePanelContext.Provider, { value: context }, createElement(ResolveView)),
    ),
  );
};

describe("resolve panel — branch input (phase 4 UI)", () => {
  it("renders the optional branch input with its aria-label and placeholder", () => {
    const html = renderPanel(contextFor());

    expect(html).toContain('aria-label="Branch with an open MR"');
    expect(html).toContain('placeholder="Branch with an open MR (optional)"');
  });

  it("disables the resolve button while the action is pending", () => {
    const html = renderPanel(contextFor({ actionPending: true }));

    // attribute-precise: `disabled` also appears inside Tailwind CSS text and
    // `aria-disabled` on tab triggers, so match the native attribute itself
    expect(html).toMatch(/<button[^>]*\sdisabled[=\s>]/);
  });

  it("keeps the resolve button enabled with an empty input — the no-branch affordance", () => {
    const html = renderPanel(contextFor());

    expect(html).toContain("Resolve comments");
    expect(html).not.toMatch(/<button[^>]*\sdisabled[=\s>]/);
  });
});
