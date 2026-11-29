// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ErrorMessage } from "@/components/shared/ErrorMessage";

describe("ErrorMessage", () => {
  it("renders diagnostic copy and a disabled recovery action", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <ErrorMessage
        title="Pipeline failed"
        message="No merge request to watch."
        action={{ label: "Retry", onClick, disabled: true }}
      />,
    );

    expect(screen.getByText("Pipeline failed")).toBeInTheDocument();
    expect(screen.getByText("No merge request to watch.")).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(retry).toBeDisabled();
    await user.click(retry);
    expect(onClick).not.toHaveBeenCalled();
  });
});
