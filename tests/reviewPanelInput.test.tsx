/**
 * The review panel's run affordance (review-standalone-flows.md H1) — the
 * modal convention: "Run AI review" opens the shared BranchInputDialog in
 * both footer states; the optional branch targets an external MR (adopted on
 * the run), an empty submit reviews the flow-level MR exactly as before
 * (the engine-side `branch` passthrough is pinned by
 * tests/engine-overhaul/reviewBranchAction.test.ts).
 */
// @vitest-environment jsdom

import "@/tests/setupDom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import ReviewView from "@/components/flows/panels/views/components/ReviewView";
import { NodePanelContext, type ActionPayload, type NodePanelContextValue } from "@/components/flows/panels/context";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";

afterEach(() => {
  vi.unstubAllGlobals();
});

const node: Node = {
  id: "node-1",
  nodeKey: "review",
  type: "review",
  status: FLOW_STATUS.PENDING,
  artifacts: [],
};

const baseFlow: FlowData = {
  id: "flow-1",
  name: "Review flow",
  status: "running",
  branches: [],
  task: {
    key: "REL-1",
    summary: "Review",
    status: "done",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [node],
};

const withMr = { ...baseFlow, mrIid: 1, mrUrl: "https://git.example.com/o/r/-/merge_requests/1" };

type RenderOptions = {
  flow?: FlowData;
  actionAsync?: NodePanelContextValue["actionAsync"];
  actionPending?: boolean;
};

const renderReview = (options: RenderOptions = {}) => {
  // the comment inbox's poll — coverage-gated, empty here
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ comments: [] }), { status: 200 }))),
  );
  const actionAsync =
    options.actionAsync ?? vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockResolvedValue({});
  const tree = (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NodePanelContext.Provider
        value={{
          flow: options.flow ?? withMr,
          node,
          action: () => undefined,
          actionAsync,
          actionPending: options.actionPending ?? false,
          actionError: null,
          resetAction: vi.fn(),
          retryAction: () => undefined,
          events: [],
          model: "model-x",
          modelChoice: null,
          setModelChoice: () => undefined,
        }}
      >
        <ReviewView />
      </NodePanelContext.Provider>
    </QueryClientProvider>
  );
  render(tree);
  return { actionAsync };
};

describe("review panel — modal run input", () => {
  it("keeps the footer action-only — the branch input lives in the dialog", () => {
    renderReview();

    expect(screen.queryByRole("textbox", { name: "Branch with an open MR" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run AI review" })).toBeInTheDocument();
  });

  it("opens the dialog from the no-flow-MR footer and submits the trimmed branch", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderReview({ flow: baseFlow });

    await user.click(screen.getByRole("button", { name: "Run AI review" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Run AI review" })).toBeInTheDocument();

    await user.type(within(dialog).getByRole("textbox", { name: "Branch with an open MR" }), "  feat/external  ");
    await user.click(within(dialog).getByRole("button", { name: "Run AI review" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.REVIEW, {
        model: "model-x",
        branch: "feat/external",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("submits without a branch from the flow-MR footer — the unchanged affordance", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderReview();

    await user.click(screen.getByRole("button", { name: "Run AI review" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Run AI review" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.REVIEW, {
        model: "model-x",
        branch: undefined,
      }),
    );
  });

  it("keeps the dialog open with the inline error when the action rejects", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderReview({
      actionAsync: vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockRejectedValue(new Error("the review run is already active")),
    });

    await user.click(screen.getByRole("button", { name: "Run AI review" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Run AI review" }));

    expect(await within(dialog).findByText("Unable to run the review")).toBeInTheDocument();
    expect(await within(dialog).findByText("the review run is already active")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledTimes(1);
  });

  it("disables the run button while the node is running", () => {
    renderReview({ flow: { ...withMr }, actionPending: false });
    // the running state is the node's status — rerender with a running node
    // through the same context shape
    const runningNode = { ...node, status: FLOW_STATUS.RUNNING };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NodePanelContext.Provider
          value={{
            flow: withMr,
            node: runningNode,
            action: () => undefined,
            actionAsync: vi.fn().mockResolvedValue({}),
            actionPending: false,
            actionError: null,
            resetAction: vi.fn(),
            retryAction: () => undefined,
            events: [],
            model: "",
            modelChoice: null,
            setModelChoice: () => undefined,
          }}
        >
          <ReviewView />
        </NodePanelContext.Provider>
      </QueryClientProvider>,
    );

    expect(screen.getAllByRole("button", { name: "Run AI review" }).length).toBeGreaterThan(0);
    // attribute-precise: match the native disabled attribute
    expect(document.body.innerHTML).toMatch(/<button[^>]*\sdisabled[=\s>]/);
  });
});
