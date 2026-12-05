/**
 * The resolve panel's optional branch entry point (resolve-external-branch.md
 * C-R1) — the modal convention: the footer stays action-only and "Resolve
 * comments" opens the shared BranchInputDialog, where the branch targets a
 * branch other than the flow-level MR; an empty submit resolves exactly as
 * before (the engine-side `branch` passthrough is pinned by
 * tests/engine-overhaul/resolveBranchAction.test.ts).
 */
// @vitest-environment jsdom

import "@/tests/setupDom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import ResolveView from "@/components/flows/panels/views/components/ResolveView";
import { NodePanelContext, type ActionPayload, type NodePanelContextValue } from "@/components/flows/panels/context";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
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

type RenderOptions = {
  actionAsync?: NodePanelContextValue["actionAsync"];
  actionPending?: boolean;
};

const renderResolve = (options: RenderOptions = {}) => {
  const actionAsync =
    options.actionAsync ?? vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockResolvedValue({});
  const tree = (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NodePanelContext.Provider
        value={{
          flow,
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
        <ResolveView />
      </NodePanelContext.Provider>
    </QueryClientProvider>
  );
  render(tree);
  return { actionAsync };
};

describe("resolve panel — modal branch input", () => {
  it("keeps the footer action-only — the branch input lives in the dialog", () => {
    renderResolve();

    expect(screen.queryByRole("textbox", { name: "Branch with an open MR" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resolve comments" })).toBeInTheDocument();
  });

  it("opens the dialog, submits the trimmed branch, and closes", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderResolve();

    await user.click(screen.getByRole("button", { name: "Resolve comments" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Resolve open comments" })).toBeInTheDocument();

    await user.type(within(dialog).getByRole("textbox", { name: "Branch with an open MR" }), "  feat/external  ");
    await user.click(within(dialog).getByRole("button", { name: "Resolve comments" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RESOLVE, {
        model: "model-x",
        branch: "feat/external",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("submits without a branch — the no-branch affordance", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderResolve();

    await user.click(screen.getByRole("button", { name: "Resolve comments" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Resolve comments" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RESOLVE, {
        model: "model-x",
        branch: undefined,
      }),
    );
  });

  it("keeps the dialog open with the inline error when the action rejects", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderResolve({
      actionAsync: vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockRejectedValue(new Error("the node is running")),
    });

    await user.click(screen.getByRole("button", { name: "Resolve comments" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Resolve comments" }));

    expect(await within(dialog).findByText("Unable to resolve the comments")).toBeInTheDocument();
    expect(await within(dialog).findByText("the node is running")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledTimes(1);
  });

  it("disables the footer button while the action is pending", () => {
    renderResolve({ actionPending: true });

    // the in-button spinner carries aria-label="Loading", so the accessible
    // name is "Loading Resolve comments" — match by substring
    expect(screen.getByRole("button", { name: /Resolve comments/ })).toBeDisabled();
  });
});
