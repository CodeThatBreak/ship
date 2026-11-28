// @vitest-environment jsdom

import "@/tests/setupDom";
import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BuildModalFooter } from "@/components/tasks/buildModal/components/BuildModalFooter";
import { BuildModalSelections } from "@/components/tasks/buildModal/components/BuildModalSelections";
import { BUILD_MODAL_ACTION } from "@/components/tasks/buildModal/constants/buildModalActions";
import { RUN_MODE } from "@/constants/execution";
import type { RepoSummary, TemplateOption } from "@/types/tasks";

vi.mock("@/components/ui/formFields/SelectField", () => {
  const SelectField = ({
    id,
    label,
    value,
    options,
    onValueChange,
    placeholder,
  }: {
    id: string;
    label: ReactNode;
    value: string | null;
    options: ReadonlyArray<{
      value: string;
      label: ReactNode;
      disabled?: boolean;
      hint?: ReactNode;
    }>;
    onValueChange: (value: string) => void;
    placeholder?: string;
  }) => (
    <div>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(event) => onValueChange(event.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      {options.map((option) =>
        option.hint ? (
          <span key={option.value} data-hint-for={option.value}>
            {option.hint}
          </span>
        ) : null,
      )}
    </div>
  );

  return { SelectField };
});

const repos: RepoSummary[] = [
  {
    id: "repo-1",
    name: "DevFlow",
    cloudUrl: "https://github.com/acme/devflow",
    localPath: null,
  },
  {
    id: "repo-2",
    name: "Docs",
    cloudUrl: "https://gitlab.com/acme/docs",
    localPath: "/tmp/docs",
  },
];

const templates: TemplateOption[] = [
  { id: "tpl-1", name: "Demo flow", startFields: [] },
  { id: "tpl-2", name: "Release flow", startFields: [] },
];

const selectionProps = {
  repos,
  templates,
  repoId: "repo-1",
  templateId: "tpl-1",
  executionMode: RUN_MODE.CLOUD,
  localModeUnavailable: true,
};

describe("BuildModalFooter", () => {
  it("invokes the cancel and start-build callbacks", () => {
    const onCancel = vi.fn();
    const onStartBuild = vi.fn();

    render(
      <BuildModalFooter
        onCancel={onCancel}
        onStartBuild={onStartBuild}
        canStartBuild
        isPending={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Start build" }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onStartBuild).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Start build" }).querySelector("svg"))
      .toHaveAttribute("width", "13");
  });

  it("disables starting when the form cannot start", () => {
    render(
      <BuildModalFooter
        onCancel={vi.fn()}
        onStartBuild={vi.fn()}
        canStartBuild={false}
        isPending={false}
      />,
    );

    expect(screen.getByRole("button", { name: "Start build" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
  });

  it("shows and disables the pending state", () => {
    render(
      <BuildModalFooter
        onCancel={vi.fn()}
        onStartBuild={vi.fn()}
        canStartBuild
        isPending
      />,
    );

    const pendingButton = screen.getByRole("button", { name: "Starting…" });
    expect(pendingButton).toBeDisabled();
    expect(pendingButton.querySelector("svg")).toHaveClass("animate-spin");
    expect(pendingButton.querySelector("svg")).toHaveAttribute("width", "13");
    expect(screen.queryByRole("button", { name: "Start build" })).not.toBeInTheDocument();
  });
});

describe("BuildModalSelections", () => {
  it("renders the current selections and mapped option labels", () => {
    render(
      <BuildModalSelections {...selectionProps} onAction={vi.fn()} />,
    );

    expect(screen.getByRole("combobox", { name: "Flow template" }))
      .toHaveDisplayValue("Demo flow");
    expect(screen.getByRole("combobox", { name: "Repository" }))
      .toHaveDisplayValue("DevFlow — github.com");
    expect(screen.getByRole("combobox", { name: "Execution mode" }))
      .toHaveDisplayValue("Cloud agent");
    expect(screen.getByRole("option", { name: "Docs — gitlab.com" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Dry run (simulated)" })).toBeInTheDocument();
  });

  it("renders placeholders and disables unavailable local mode with a warning hint", () => {
    render(
      <BuildModalSelections
        {...selectionProps}
        repoId=""
        templateId=""
        onAction={vi.fn()}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Flow template" }))
      .toHaveDisplayValue("Select template…");
    expect(screen.getByRole("combobox", { name: "Repository" }))
      .toHaveDisplayValue("Select repo…");
    expect(screen.getByRole("option", { name: "Local (SDK)" })).toBeDisabled();
    expect(screen.getByText("(no local path)")).toHaveClass("text-warning");
  });

  it("enables local mode without a warning when a local path is available", () => {
    render(
      <BuildModalSelections
        {...selectionProps}
        localModeUnavailable={false}
        onAction={vi.fn()}
      />,
    );

    expect(screen.getByRole("option", { name: "Local (SDK)" })).toBeEnabled();
    expect(screen.queryByText("(no local path)")).not.toBeInTheDocument();
  });

  it("dispatches typed actions for each selection", () => {
    const onAction = vi.fn();
    render(<BuildModalSelections {...selectionProps} onAction={onAction} />);

    fireEvent.change(screen.getByRole("combobox", { name: "Flow template" }), {
      target: { value: "tpl-2" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Repository" }), {
      target: { value: "repo-2" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Execution mode" }), {
      target: { value: RUN_MODE.DRY_RUN },
    });

    expect(onAction.mock.calls).toEqual([
      [{ type: BUILD_MODAL_ACTION.TEMPLATE_SELECTED, templateId: "tpl-2" }],
      [{ type: BUILD_MODAL_ACTION.REPO_SELECTED, repoId: "repo-2" }],
      [{
        type: BUILD_MODAL_ACTION.EXECUTION_MODE_SELECTED,
        executionMode: RUN_MODE.DRY_RUN,
      }],
    ]);
  });
});
