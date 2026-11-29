/** Pipeline run inputs live in a modal; the footer stays action-only. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import PipelineView from "@/components/flows/panels/views/components/pipelineView/PipelineView";
import { PipelineFooter, type PipelineFooterProps } from "@/components/flows/panels/views/components/pipelineView/components/PipelineFooter";
import { pipelineCheckPayload } from "@/components/flows/panels/views/utils/pipelineCheckPayload";
import { NodePanelContext, type NodePanelContextValue } from "@/components/flows/panels/context";
import { FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";

const node: Node = {
  id: "node-1",
  nodeKey: "ci",
  type: "pipeline",
  status: FLOW_STATUS.FAILED,
  kind: "builtin",
  output: { pipelineId: 7, status: "failed", fixes: 2 },
  artifacts: [],
};

const flow: FlowData = {
  id: "flow-1",
  name: "Gate flow",
  status: "running",
  mrUrl: "https://git.example.com/o/r/-/merge_requests/1",
  branches: [],
  task: {
    key: "REL-1",
    summary: "Gate",
    status: "done",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [node],
};

const contextFor = (nodeOverride: Partial<Node>, flowOverride: Partial<FlowData> = {}): NodePanelContextValue => ({
  flow: { ...flow, ...flowOverride },
  node: { ...node, ...nodeOverride },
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
});

const renderPanel = (context: NodePanelContextValue): string => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(NodePanelContext.Provider, { value: context }, createElement(PipelineView)),
    ),
  );
};

const footerProps = (overrides: Partial<PipelineFooterProps> = {}): PipelineFooterProps => ({
  done: false,
  hasMr: true,
  output: { pipelineId: 7, status: "failed", fixes: 0 },
  onOpenInput: () => undefined,
  pending: false,
  ...overrides,
});

const renderFooter = (overrides: Partial<PipelineFooterProps> = {}): string =>
  renderToStaticMarkup(createElement(PipelineFooter, footerProps(overrides)));

describe("CI-gate panel — modal run inputs", () => {
  it("keeps the footer action-only", () => {
    const html = renderPanel(contextFor({}));

    expect(html).not.toContain('aria-label="Branch with an open MR"');
    expect(html).toContain("Check pipeline");
  });

  it("keeps the cold-flow attach action available with no MR", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.PENDING, output: null }, { mrUrl: undefined }),
    );

    expect(html).toContain("Choose a branch with an open MR in the run dialog to attach this gate.");
    expect(html).toContain("Check pipeline");
  });

  it("shows the watch-only recorded status on a done-not-green gate — no green banner", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: "failed", fixes: 0, watchOnly: true } }),
    );

    expect(html).not.toContain("is green");
    expect(html).toContain("Pipeline #7 failed — watch-only mode recorded the status and continued.");
    expect(html).toContain("Pipeline #7 · failed");
  });

  it("names the merged MR on the G4 release terminal", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: "failed", fixes: 0, mrState: "merged" } }),
    );

    expect(html).not.toContain("is green");
    expect(html).toContain("Pipeline #7 failed — the MR merged, so the gate continued.");
  });

  it("still renders the green banner on a done + success gate", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: "success", fixes: 2 } }),
    );

    expect(html).toContain("Pipeline #7 is green after 2 fix runs.");
  });
});

describe("pipeline footer actions", () => {
  it("keeps Check pipeline / Re-check pipeline labels", () => {
    expect(renderFooter({})).toContain("Check pipeline");
    expect(renderFooter({ done: true })).toContain("Re-check pipeline");
  });

  it("sends trimmed branch and guidance in the payload", () => {
    expect(pipelineCheckPayload("model-x", {
      branch: "  feat/external  ",
      guidance: "  Fix CI  ",
    })).toEqual({
      model: "model-x",
      branch: "feat/external",
      guidance: "Fix CI",
    });
    expect(pipelineCheckPayload("", { branch: "  ", guidance: "" })).toEqual({
      model: undefined,
      branch: undefined,
      guidance: undefined,
    });
  });

  it("disables the buttons while the action is pending", () => {
    const html = renderFooter({ pending: true });
    expect(html).toMatch(/<button[^>]*\sdisabled[=\s>]/);
  });
});
