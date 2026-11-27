/**
 * Phase 3 (UI) — the CI-gate panel's branch entry point and honest status
 * surfaces (pipeline-external-watch.md: the Phase-3 row, H1 cold-flow
 * attach, H2 "events carry the nuance, never a green gate implying green
 * CI"). The footer input mirrors the resolve panel's delivered entry point;
 * the engine-side `branch` passthrough is pinned by the Phase-2 tests, the
 * payload shape here (`pipelineCheckPayload` — the one line the footer's
 * Enter/button handlers both fire). Rendered states only, per the repo's
 * static-markup UI-test convention: the typed-branch state renders through
 * the extracted `PipelineFooter` (the container owns the input's local
 * state).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import PipelineView from "@/components/flows/panels/views/components/PipelineView";
import { PipelineFooter, type PipelineFooterProps } from "@/components/flows/panels/views/components/PipelineFooter";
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
  pipelineId: 7,
  fixes: 0,
  watchOnly: false,
  branch: "",
  onBranchChange: () => undefined,
  action: () => undefined,
  model: "",
  pending: false,
  ...overrides,
});

const renderFooter = (overrides: Partial<PipelineFooterProps> = {}): string =>
  renderToStaticMarkup(createElement(PipelineFooter, footerProps(overrides)));

describe("CI-gate panel — branch input (phase 3 UI)", () => {
  it("renders the optional branch input beside the check affordance", () => {
    const html = renderPanel(contextFor({}));

    expect(html).toContain('aria-label="Branch with an open MR"');
    expect(html).toContain('placeholder="Branch with an open MR (optional)"');
    expect(html).toContain("Check pipeline");
  });

  it("keeps the input and button available with no MR — the cold-flow attach lever (H1)", () => {
    const html = renderPanel(contextFor({}, { mrUrl: undefined }));

    expect(html).toContain("No MR yet — type a branch with an open MR to watch it");
    expect(html).toContain('aria-label="Branch with an open MR"');
    expect(html).toContain("Check pipeline");
  });

  it("shows the watch-only recorded status on a done-not-green gate — no green banner (H2)", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: "failed", fixes: 0, watchOnly: true } }),
    );

    expect(html).not.toContain("is green");
    expect(html).toContain("Pipeline #7 failed — watch-only gate recorded the status and continued.");
    // the honest badge renders through the shared body
    expect(html).toContain("Pipeline #7 · failed");
  });

  it("names the merged MR on the G4 release terminal", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: "failed", fixes: 0, mrState: "merged" } }),
    );

    expect(html).not.toContain("is green");
    expect(html).toContain("Pipeline #7 failed — the MR merged, the gate released.");
  });

  it("still renders the green banner on a done + success gate", () => {
    const html = renderPanel(
      contextFor({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: "success", fixes: 2 } }),
    );

    expect(html).toContain("Pipeline #7 is green after 2 fix runs.");
  });
});

describe("pipeline footer — Watch branch affordance (phase 3 UI)", () => {
  it("labels the button Watch branch once a branch is typed", () => {
    const html = renderFooter({ branch: "  feat/external  " });

    expect(html).toContain("Watch branch");
    expect(html).not.toContain("Check pipeline");
  });

  it("keeps Check pipeline / Re-check pipeline without a branch", () => {
    expect(renderFooter({})).toContain("Check pipeline");
    expect(renderFooter({ done: true })).toContain("Re-check pipeline");
    expect(renderFooter({})).not.toContain("Watch branch");
  });

  it("sends the trimmed branch in the payload — an empty input sends no branch (H1)", () => {
    // pinned deliberately: the empty-branch payload carries `branch:
    // undefined` (the resolve payload's shape — the route reads undefined as
    // no branch, so the DB-only fallback chain runs)
    expect(pipelineCheckPayload("model-x", "  feat/external  ")).toEqual({ model: "model-x", branch: "feat/external" });
    expect(pipelineCheckPayload("", "  ")).toEqual({ model: undefined, branch: undefined });
  });

  it("disables the buttons while the action is pending", () => {
    const html = renderFooter({ pending: true });

    // attribute-precise: `disabled` also appears inside Tailwind CSS text,
    // so match the native attribute itself
    expect(html).toMatch(/<button[^>]*\sdisabled[=\s>]/);
  });
});
