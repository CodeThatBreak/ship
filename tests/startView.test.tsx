// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import StartView from "@/components/flows/panels/views/components/StartView";
import {
  NodePanelContext,
  type NodePanelContextValue,
} from "@/components/flows/panels/context";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";

vi.mock("@usefy/json-viewer", () => {
  const JsonViewer = ({ data }: { data?: unknown }) => (
    <pre data-testid="json-viewer">{JSON.stringify(data)}</pre>
  );
  return { JsonViewer };
});

function makeNode(overrides: Partial<Node> = {}): Node {
  return {
    id: "node_start",
    nodeKey: "start",
    type: "start",
    status: FLOW_STATUS.PENDING,
    config: {
      contract: [{ key: "projectName", label: "Project name", type: "string", required: true }],
    },
    artifacts: [],
    ...overrides,
  };
}

function renderStart(node: Node, actionAsync = vi.fn().mockResolvedValue({})) {
  const flow: FlowData = {
    id: "flow_start",
    name: "Start flow",
    status: FLOW_STATUS.ACTIVE,
    task: {
      key: "DEMO-1",
      summary: "Start flow",
      status: "In Progress",
      issueType: "Story",
      priority: "High",
      prdText: "",
      figmaUrls: [],
      externalUrl: "",
    },
    nodes: [node],
  };
  const context: NodePanelContextValue = {
    flow,
    node,
    action: vi.fn(),
    actionAsync,
    actionPending: false,
    actionError: null,
    resetAction: vi.fn(),
    retryAction: vi.fn(),
    events: [],
    model: "",
    modelChoice: null,
    setModelChoice: vi.fn(),
  };

  render(
    <NodePanelContext.Provider value={context}>
      <StartView />
    </NodePanelContext.Provider>,
  );

  return actionAsync;
}

describe("StartView", () => {
  it("opens the form only after Start finds a missing required value", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(makeNode());

    expect(screen.queryByRole("textbox", { name: "Project name" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Provide values & start" }));

    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Project name" }),
      "Apollo",
    );
    await user.click(within(dialog).getByRole("button", { name: "Start flow" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
        nodeKey: "start",
        input: { projectName: "Apollo" },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("starts directly from defaults and omits blank optional fields", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(
      makeNode({
        config: {
          contract: [
            {
              key: "branchName",
              label: "Branch name",
              type: "string",
              required: true,
              default: "feature/default",
            },
            { key: "note", label: "Note", type: "string", required: false },
          ],
        },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Start flow" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: { branchName: "feature/default" },
    });
  });

  it("opens the form to correct an invalid supplied value", async () => {
    const user = userEvent.setup();
    renderStart(
      makeNode({
        input: { count: "not-a-number" },
        config: {
          contract: [{ key: "count", label: "Count", type: "number", required: false }],
        },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Review values & start" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("must be a number");
    expect(within(dialog).getByRole("spinbutton", { name: "Count" })).toBeInvalid();
  });

  it("keeps server errors in the open form", async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn().mockRejectedValue(new Error("Start contract violated"));
    renderStart(makeNode(), actionAsync);

    await user.click(screen.getByRole("button", { name: "Provide values & start" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Project name" }),
      "Apollo",
    );
    await user.click(within(dialog).getByRole("button", { name: "Start flow" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Start contract violated");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders completed output in the JSON viewer without an editable form", () => {
    renderStart(
      makeNode({
        status: FLOW_STATUS.DONE,
        output: { projectName: "Apollo", metadata: { priority: "high" } },
      }),
    );

    expect(screen.queryByRole("textbox", { name: "Project name" })).not.toBeInTheDocument();
    expect(screen.getByTestId("json-viewer")).toHaveTextContent(
      '"metadata":{"priority":"high"}',
    );
  });

  it("starts a no-contract flow without opening a form", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(makeNode({ config: { contract: [] } }));

    await user.click(screen.getByRole("button", { name: "Start flow" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: undefined,
    });
  });
});
