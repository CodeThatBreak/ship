// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pencil, Play } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { NodeActionState } from "@/modules/nodeStatus/components/NodeActionState";

describe("NodeActionState", () => {
  it("renders a centered message with actions", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();

    render(
      <NodeActionState
        icon={Play}
        heading="Ready to start"
        description="Saved values are ready."
        actions={[
          { id: "start-flow", label: "Start flow", icon: Play },
          {
            id: "edit-values",
            label: "Edit values",
            icon: Pencil,
            variant: "outline",
          },
        ]}
        onAction={onAction}
      />,
    );

    expect(screen.getByRole("heading", { name: "Ready to start" })).toBeInTheDocument();
    expect(screen.getByText("Saved values are ready.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit values" }));
    await user.click(screen.getByRole("button", { name: "Start flow" }));
    expect(onAction).toHaveBeenNthCalledWith(1, "edit-values");
    expect(onAction).toHaveBeenNthCalledWith(2, "start-flow");
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it("renders a terminal summary without actions", () => {
    render(
      <NodeActionState
        icon={Play}
        tone="success"
        heading="Flow started"
        description="No values were published."
      />,
    );

    expect(screen.getByRole("heading", { name: "Flow started" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("announces an error state and disables a loading action", () => {
    render(
      <NodeActionState
        icon={Play}
        tone="error"
        heading="Start failed"
        description="Review the values and try again."
        actions={[{ id: "start-flow", label: "Starting…", loading: true }]}
        onAction={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Start failed");
    expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
  });
});
