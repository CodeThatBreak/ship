// @vitest-environment jsdom

import "@/tests/setupDom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import PipelineView from "@/components/flows/panels/views/components/pipelineView/PipelineView";
import {
  NodePanelContext,
  type ActionPayload,
  type NodePanelContextValue,
} from "@/components/flows/panels/context";
import type { FeedEvent } from "@/components/chat/timeline";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import type { BranchRow, FlowData, Node } from "@/types/flow";

function makeNode(overrides: Partial<Node> = {}): Node {
  return {
    id: "node-pipeline",
    nodeKey: "ci",
    type: "pipeline",
    status: FLOW_STATUS.PENDING,
    config: {
      max_fix_attempts: 3,
      poll_interval_sec: 20,
      play_manual_jobs: true,
      auto_trigger_pipeline: true,
      gate_timeout_min: 80,
    },
    artifacts: [],
    ...overrides,
  };
}

const baseFlow: FlowData = {
  id: "flow-pipeline",
  name: "Pipeline flow",
  status: FLOW_STATUS.ACTIVE,
  mrIid: 1,
  mrUrl: "https://git.example.com/o/r/-/merge_requests/1",
  branches: [],
  task: {
    key: "DEV-1",
    summary: "Pipeline",
    status: "In Progress",
    issueType: "Story",
    priority: "High",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [],
};

function renderPipeline({
  node = makeNode(),
  flow = baseFlow,
  action = vi.fn<(a: string, b?: ActionPayload) => void>(),
  actionAsync = vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockResolvedValue({}),
  actionPending = false,
  events = [],
}: {
  node?: Node;
  flow?: FlowData;
  action?: NodePanelContextValue["action"];
  actionAsync?: NodePanelContextValue["actionAsync"];
  actionPending?: boolean;
  events?: FeedEvent[];
} = {}) {
  const context: NodePanelContextValue = {
    flow: { ...flow, nodes: [node] },
    node,
    action,
    actionAsync,
    actionPending,
    actionError: null,
    resetAction: vi.fn(),
    retryAction: vi.fn(),
    events,
    model: "model-x",
    modelChoice: null,
    setModelChoice: vi.fn(),
  };

  const view = render(
    <NodePanelContext.Provider value={context}>
      <PipelineView />
    </NodePanelContext.Provider>,
  );

  return { action, actionAsync, unmount: view.unmount };
}

function branchFact(name: string, mrIid: number): BranchRow {
  return {
    id: `branch-${mrIid}`,
    flowId: baseFlow.id,
    name,
    status: FLOW_STATUS.DONE,
    mrIid,
    mrUrl: `https://git.example.com/o/r/-/merge_requests/${mrIid}`,
    order: mrIid,
  };
}

function failureEvent(message: string): FeedEvent {
  return {
    id: "event-pipeline-failure",
    flowId: baseFlow.id,
    nodeId: "node-pipeline",
    type: "error",
    message,
    data: { nodeKey: "ci" },
    createdAt: "2026-11-29T12:50:58.818Z",
  };
}

describe("PipelineView", () => {
  it("opens a run-input modal and submits branch plus fix guidance", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline();

    expect(screen.queryByRole("textbox", { name: "Branch with an open MR" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Branch with an open MR" }),
      "  feature/external  ",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "Fix guidance" }),
      "Fix the flaky integration test first.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Watch branch" }));

    await waitFor(() => expect(actionAsync).toHaveBeenCalledWith(
      FLOW_ACTION.PIPELINE,
      {
        model: "model-x",
        branch: "feature/external",
        guidance: "Fix the flaky integration test first.",
      },
    ));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("submits the modal with Enter", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline();

    await user.click(screen.getByRole("button", { name: "Check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Branch with an open MR" }),
      "feature/enter{Enter}",
    );

    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      model: "model-x",
      branch: "feature/enter",
      guidance: undefined,
    });
  });

  it("requires an explicit branch when multiple MRs make the fallback ambiguous", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      flow: {
        ...baseFlow,
        mrIid: undefined,
        mrUrl: undefined,
        branches: [branchFact("feature/one", 2), branchFact("feature/two", 3)],
      },
    });

    await user.click(screen.getByRole("button", { name: "Check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Check pipeline" }));

    expect(await within(dialog).findByText("Choose a branch because this flow has multiple merge requests.")).toBeInTheDocument();
    expect(actionAsync).not.toHaveBeenCalled();
    await user.type(
      within(dialog).getByRole("textbox", { name: "Branch with an open MR" }),
      "feature/two",
    );
    await user.click(within(dialog).getByRole("button", { name: "Watch branch" }));
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      model: "model-x",
      branch: "feature/two",
      guidance: undefined,
    });
  });

  it("preserves the last external branch in the re-check modal", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: {
          pipelineId: 7,
          status: "success",
          fixes: 1,
          branchName: "feature/external",
        },
      }),
    });

    await user.click(screen.getByRole("button", { name: "Re-check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "Branch with an open MR" }))
      .toHaveValue("feature/external");
    await user.click(within(dialog).getByRole("button", { name: "Watch branch" }));
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      model: "model-x",
      branch: "feature/external",
      guidance: undefined,
    });
  });

  it("disables modal fields while the run action is pending", async () => {
    const user = userEvent.setup();
    let resolveAction: ((value: unknown) => void) | undefined;
    const actionAsync = vi.fn(
      () => new Promise<unknown>((resolve) => {
        resolveAction = resolve;
      }),
    );
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole("button", { name: "Check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    const branch = within(dialog).getByRole("textbox", { name: "Branch with an open MR" });
    await user.click(within(dialog).getByRole("button", { name: "Check pipeline" }));

    expect(branch).toBeDisabled();
    const form = branch.closest("form");
    if (!form) throw new Error("Pipeline input is not inside a form");
    expect(form).toHaveAttribute("aria-busy", "true");
    if (!resolveAction) throw new Error("Pipeline action promise was not created");
    resolveAction({});

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("does not present last-published green output as a running result", () => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.RUNNING,
        capabilities: { refinable: true },
        output: { pipelineId: 7, status: "success", fixes: 0 },
      }),
    });

    expect(screen.queryByText(/Pipeline #7 is green/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check pipeline" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop gate" })).toBeInTheDocument();
  });

  it("shows the persisted node error in the panel", () => {
    renderPipeline({
      node: makeNode({ status: FLOW_STATUS.FAILED }),
      events: [failureEvent("no merge request yet — name a branch with an open MR or run a build first")],
    });

    expect(screen.getByText("This step failed")).toBeInTheDocument();
    expect(screen.getByText("no merge request yet — name a branch with an open MR or run a build first")).toBeInTheDocument();
  });

  it("does not show a stale green result or retrigger after a failed re-check", () => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.FAILED,
        output: { pipelineId: 7, status: "success", fixes: 0 },
      }),
      events: [failureEvent("Pipeline check failed before publishing a new result")],
    });

    expect(screen.queryByText(/Pipeline #7 is green/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retrigger pipeline" })).not.toBeInTheDocument();
    expect(screen.getByText("Pipeline check failed before publishing a new result")).toBeInTheDocument();
  });

  it("retriggers only a recorded failed pipeline", async () => {
    const user = userEvent.setup();
    const { action } = renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.FAILED,
        output: { pipelineId: 7, status: "failed", fixes: 2 },
      }),
    });

    await user.click(screen.getByRole("button", { name: "Retrigger pipeline" }));
    expect(action).toHaveBeenCalledWith(FLOW_ACTION.RETRIGGER_PIPELINE, { nodeKey: "ci" });
  });

  it.each(["canceled", "running"])(
    "does not offer retrigger for a %s pipeline",
    (status) => {
      renderPipeline({
        node: makeNode({
          status: FLOW_STATUS.FAILED,
          output: { pipelineId: 7, status, fixes: 0, timedOut: status === "running" },
        }),
      });
      expect(screen.queryByRole("button", { name: "Retrigger pipeline" })).not.toBeInTheDocument();
    },
  );

  it("renders watch-only timeout nuance on a done-not-green gate", () => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: {
          pipelineId: null,
          status: "unknown",
          fixes: 0,
          watchOnly: true,
          timedOut: true,
        },
      }),
    });

    expect(screen.getByText("Pipeline #— did not finish before the timeout — watch-only mode recorded the status and continued.")).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #— is green/)).not.toBeInTheDocument();
  });

  it("switches to the Usage tab", async () => {
    const user = userEvent.setup();
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: { pipelineId: 7, status: "success", fixes: 0 },
      }),
    });

    await user.click(screen.getByRole("tab", { name: "Usage" }));
    expect(screen.getByText("No usage recorded yet.")).toBeInTheDocument();
  });

  it("opens typed config from the header and saves the pipeline snapshot", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline();

    await user.click(screen.getByRole("button", { name: "Configure" }));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByRole("spinbutton", { name: "Max fix attempts" }));
    await user.type(within(dialog).getByRole("spinbutton", { name: "Max fix attempts" }), "0");
    await user.clear(within(dialog).getByRole("spinbutton", { name: "Poll interval (seconds)" }));
    await user.type(within(dialog).getByRole("spinbutton", { name: "Poll interval (seconds)" }), "5");
    await user.click(within(dialog).getByRole("checkbox", { name: "Play manual jobs" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "Fix-run prompt body" }),
      "Fix the failing CI jobs.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Save config" }));

    await waitFor(() => expect(actionAsync).toHaveBeenCalledWith(
      FLOW_ACTION.SET_NODE_CONFIG,
      {
        nodeKey: "ci",
        config: {
          fix_prompt_body: "Fix the failing CI jobs.",
          max_fix_attempts: 0,
          poll_interval_sec: 5,
          play_manual_jobs: false,
          auto_trigger_pipeline: true,
          gate_timeout_min: 80,
        },
      },
    ));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps config errors inline and does not submit invalid values", async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline();

    await user.click(screen.getByRole("button", { name: "Configure" }));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByRole("spinbutton", { name: "Poll interval (seconds)" }));
    await user.click(within(dialog).getByRole("button", { name: "Save config" }));

    expect(await within(dialog).findByText("Enter a whole number of 1 or more.")).toBeInTheDocument();
    expect(actionAsync).not.toHaveBeenCalled();
  });

  it("keeps the config dialog open on a server error", async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn(async () => {
      throw new Error("Config rejected");
    });
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole("button", { name: "Configure" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save config" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Config rejected");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("disables config fields while the snapshot save is pending", async () => {
    const user = userEvent.setup();
    let resolveSave: ((value: unknown) => void) | undefined;
    const actionAsync = vi.fn(
      () => new Promise<unknown>((resolve) => {
        resolveSave = resolve;
      }),
    );
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole("button", { name: "Configure" }));
    const dialog = await screen.findByRole("dialog");
    const pollInterval = within(dialog).getByRole("spinbutton", { name: "Poll interval (seconds)" });
    await user.click(within(dialog).getByRole("button", { name: "Save config" }));

    expect(pollInterval).toBeDisabled();
    const form = pollInterval.closest("form");
    if (!form) throw new Error("Pipeline config input is not inside a form");
    expect(form).toHaveAttribute("aria-busy", "true");
    if (!resolveSave) throw new Error("Config save promise was not created");
    resolveSave({});

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps a rejected run action in the open input dialog", async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn(async () => {
      throw new Error("No merge request to watch");
    });
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole("button", { name: "Check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Check pipeline" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("No merge request to watch");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("submits through standard form semantics", async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockResolvedValue({});
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole("button", { name: "Check pipeline" }));
    const dialog = await screen.findByRole("dialog");
    const branch = within(dialog).getByRole("textbox", { name: "Branch with an open MR" });
    const form = branch.closest("form");
    if (!form) throw new Error("Pipeline input is not inside a form");
    fireEvent.submit(form);
    await waitFor(() => expect(actionAsync).toHaveBeenCalledTimes(1));
  });
});
