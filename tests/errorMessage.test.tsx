// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ErrorMessage } from "@/components/shared/ErrorMessage";

describe("ErrorMessage", () => {
  it("renders an accessible title and message", () => {
    render(
      <ErrorMessage
        title="Unable to start build"
        message="The repository is no longer available."
      />,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Unable to start build")).toBeInTheDocument();
    expect(
      screen.getByText("The repository is no longer available."),
    ).toBeInTheDocument();
  });

  it("renders and invokes an optional recovery action", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <ErrorMessage
        message="Try again."
        action={{ label: "Retry", onClick }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it("uses a default title when none is provided", () => {
    render(<ErrorMessage message="Try again." />);

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });
});
