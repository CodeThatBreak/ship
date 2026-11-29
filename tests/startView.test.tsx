// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import StartView from "@/components/flows/panels/views/components/startView/StartView";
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
    trigger: { type: "manual" },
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
  it.each(["auto", "debounced"] as const)(
    "does not offer manual actions for a pending %s start",
    (type) => {
      renderStart(makeNode({ trigger: { type } }));

      expect(screen.queryByRole("button", { name: /start|edit values/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Ready to start" })).not.toBeInTheDocument();
    },
  );

  it("keeps retry available for a failed auto start", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(
      makeNode({
        status: FLOW_STATUS.FAILED,
        trigger: { type: "auto" },
        config: { contract: [] },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Start again" }));

    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: undefined,
    });
  });

  it("opens the form only after Start finds a missing required value", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(makeNode());

    expect(screen.queryByRole("textbox", { name: "Project name" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit values" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Provide values & start" }));

    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Project name" }),
      "Apollo",
    );
    await user.click(within(dialog).getByRole("button", { name: "Start with values" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
        nodeKey: "start",
        input: { projectName: "Apollo" },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("starts directly with valid defaults and omits blank optional fields", async () => {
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

    expect(screen.getByRole("heading", { name: "Ready to start" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit values" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start with values" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: { branchName: "feature/default" },
    });
  });

  it("does not count a cleared required default as missing", async () => {
    const user = userEvent.setup();
    renderStart(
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
          ],
        },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Edit values" }));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByRole("textbox", { name: "Branch name" }));

    expect(
      within(dialog).getByRole("heading", { name: "Review start values" }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText("Provide start values")).not.toBeInTheDocument();
  });

  it("lets valid saved values be edited before starting", async () => {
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
          ],
        },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Edit values" }));
    const dialog = await screen.findByRole("dialog");
    expect(actionAsync).not.toHaveBeenCalled();

    const branchInput = within(dialog).getByRole("textbox", { name: "Branch name" });
    await user.clear(branchInput);
    await user.type(branchInput, "feature/edited");
    await user.click(within(dialog).getByRole("button", { name: "Start with values" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
        nodeKey: "start",
        input: { branchName: "feature/edited" },
      }),
    );
  });

  it("uses approval copy for an approval-triggered start with values", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(makeNode({ trigger: { type: "approval" } }));

    await user.click(screen.getByRole("button", { name: "Provide values & approve" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Project name" }),
      "Apollo",
    );
    await user.click(within(dialog).getByRole("button", { name: "Approve & start" }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
        nodeKey: "start",
        input: { projectName: "Apollo" },
      }),
    );
  });

  it("uses approval copy for a start without contract values", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(
      makeNode({ trigger: { type: "approval" }, config: { contract: [] } }),
    );

    expect(
      screen.getByText("No start values are required. Approve to start the flow."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit values" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve & start" }));

    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: undefined,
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
    await user.click(within(dialog).getByRole("button", { name: "Start with values" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Start contract violated");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("disables fields while a submission is pending", async () => {
    const user = userEvent.setup();
    let resolveSubmission: ((value: unknown) => void) | undefined;
    const actionAsync = vi.fn(
      () => new Promise((resolve) => {
        resolveSubmission = resolve;
      }),
    );
    renderStart(makeNode(), actionAsync);

    await user.click(screen.getByRole("button", { name: "Provide values & start" }));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("textbox", { name: "Project name" });
    await user.type(input, "Apollo");
    await user.click(within(dialog).getByRole("button", { name: "Start with values" }));

    expect(input).toBeDisabled();
    const form = input.closest("form");
    if (!form) throw new Error("Start input is not inside a form");
    expect(form).toHaveAttribute("aria-busy", "true");
    if (!resolveSubmission) throw new Error("Submission promise was not created");
    resolveSubmission({});

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("renders a centered error state with retry and edit actions", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(
      makeNode({ status: FLOW_STATUS.FAILED, input: { projectName: "Apollo" } }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Start failed");
    expect(screen.getByRole("button", { name: "Edit values" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start again" }));

    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: { projectName: "Apollo" },
    });
  });

  it("renders completed output in the JSON viewer without an editable form", () => {
    renderStart(
      makeNode({
        status: FLOW_STATUS.DONE,
        output: { projectName: "Apollo", metadata: { priority: "high" } },
      }),
    );

    expect(screen.queryByRole("textbox", { name: "Project name" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start|edit values/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("json-viewer")).toHaveTextContent(
      '"metadata":{"priority":"high"}',
    );
  });

  it("reports a completed start that published no values", () => {
    renderStart(makeNode({ status: FLOW_STATUS.DONE, output: {} }));

    expect(screen.getByRole("heading", { name: "Flow started" })).toBeInTheDocument();
    expect(screen.getByText(/No values were published/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start|edit values/i })).not.toBeInTheDocument();
  });

  it("starts a no-contract flow without opening a form", async () => {
    const user = userEvent.setup();
    const actionAsync = renderStart(makeNode({ config: { contract: [] } }));

    expect(
      screen.getByText("No start values are required. Start the flow when you are ready."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit values" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start flow" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RUN_NODE, {
      nodeKey: "start",
      input: undefined,
    });
  });
});
