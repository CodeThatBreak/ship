// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PanelShell } from "@/components/flows/panels/components/shell/PanelShell";
import { NodePanelContext, type NodePanelContextValue } from "@/components/flows/panels/context";
import type { FlowData, Node } from "@/types/flow";

const node: Node = {
  id: "node-failed",
  nodeKey: "failed",
  type: "pipeline",
  status: "failed",
  artifacts: [],
};

const flow: FlowData = {
  id: "flow-shell",
  name: "Shell flow",
  status: "active",
  nodes: [node],
  task: {
    key: "SHELL-1",
    summary: "Shell",
    status: "open",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
};

function renderShell(labels: { failedRetryLabel?: string; actionRetryLabel?: string } = {}) {
  const context: NodePanelContextValue = {
    flow,
    node,
    action: vi.fn(),
    actionAsync: vi.fn(async () => ({})),
    actionPending: false,
    actionError: new Error("Action rejected"),
    resetAction: vi.fn(),
    retryAction: vi.fn(),
    events: [],
    model: "",
    modelChoice: null,
    setModelChoice: vi.fn(),
  };
  return render(
    <NodePanelContext.Provider value={context}>
      <PanelShell node={node} flow={flow} {...labels}>
        <div>Panel content</div>
      </PanelShell>
    </NodePanelContext.Provider>,
  );
}

describe("PanelShell retry labels", () => {
  it("keeps Retry as the default for other panels", () => {
    renderShell();
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(2);
  });

  it("supports panel-specific failed-step and action-error labels", () => {
    renderShell({ failedRetryLabel: "Replay last input", actionRetryLabel: "Retry last action" });
    expect(screen.getByRole("button", { name: "Replay last input" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry last action" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});
