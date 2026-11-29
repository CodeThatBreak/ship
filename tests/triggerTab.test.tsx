// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TriggerTab } from "@/components/templateEditor/components/configurator/components/TriggerTab";
import {
  APPROVAL_GATE_FIELD,
} from "@/components/templateEditor/constants";
import type { EditorNode } from "@/components/templateEditor/types";

function makeNode(overrides: Partial<EditorNode> = {}): EditorNode {
  return {
    key: "agent",
    nodeTemplateId: "draft:agent",
    label: "Agent",
    trigger: { type: "manual" },
    joinMode: "all",
    config: {},
    inputMap: {},
    kind: "agent",
    icon: null,
    catalogName: "Agent",
    isBuiltin: false,
    ...overrides,
  };
}

function renderTab(node: EditorNode) {
  const onChange = vi.fn();
  render(<TriggerTab node={node} onChange={onChange} />);
  return onChange;
}

describe("TriggerTab — the approval gate (node-trigger-approval-split plan §6.1)", () => {
  it.each(["auto", "manual", "debounced"] as const)(
    "shows the approval toggle for every node kind (trigger %s)",
    (type) => {
      renderTab(makeNode({ trigger: { type } }));

      expect(screen.getByRole("switch", { name: APPROVAL_GATE_FIELD.LABEL })).toBeInTheDocument();
    },
  );

  it("shows the approval toggle for a node with no trigger draft yet", () => {
    renderTab(makeNode({ trigger: { type: "auto" } }));

    expect(screen.getByRole("switch", { name: APPROVAL_GATE_FIELD.LABEL })).toBeInTheDocument();
  });

  it("changes the approval flag independently of the start mode", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const first = render(<TriggerTab node={makeNode()} onChange={onChange} />);
    await user.click(screen.getByRole("switch", { name: APPROVAL_GATE_FIELD.LABEL }));
    expect(onChange).toHaveBeenCalledWith({
      trigger: { type: "manual", wait_for_approval: true },
    });
    first.unmount();

    onChange.mockClear();
    const gated = render(
      <TriggerTab
        node={makeNode({ trigger: { type: "manual", wait_for_approval: true } })}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole("switch", { name: APPROVAL_GATE_FIELD.LABEL }));
    expect(onChange).toHaveBeenCalledWith({
      trigger: { type: "manual", wait_for_approval: false },
    });
    gated.unmount();
  });

  it("keeps the start mode while the approval flag changes", async () => {
    const user = userEvent.setup();
    const onChange = renderTab(
      makeNode({ trigger: { type: "auto", wait_for: "webhook" } }),
    );

    await user.click(screen.getByRole("switch", { name: APPROVAL_GATE_FIELD.LABEL }));

    expect(onChange).toHaveBeenCalledWith({
      trigger: { type: "auto", wait_for: "webhook", wait_for_approval: true },
    });
  });

  it("disables the toggle for a debounced start mode", () => {
    renderTab(makeNode({ trigger: { type: "debounced", minutes: 5 } }));

    expect(
      screen.getByRole("switch", { name: APPROVAL_GATE_FIELD.LABEL }),
    ).toHaveAttribute("data-disabled");
  });

  it("preserves the debounced quiet period and the timer delay settings", () => {
    renderTab(makeNode({ trigger: { type: "debounced", minutes: 7 } }));
    expect(screen.getByLabelText("Wait for inactivity (minutes)")).toHaveValue(7);
  });

  it("keeps the auto-only wait-for section for a webhook wait", () => {
    renderTab(makeNode({ trigger: { type: "auto", wait_for: "webhook" } }));

    expect(screen.getByText("Resume when")).toBeInTheDocument();
  });
});
