// @vitest-environment jsdom

import "@/tests/setupDom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PipelinePolicyFields } from "@/components/templateEditor/components/configurator/components/PipelinePolicyFields";
import { ConfigFieldRow } from "@/components/templateEditor/components/configurator/components/fields/components/ConfigFieldRow";
import type { EditorNode } from "@/components/templateEditor/types";

const node: EditorNode = {
  key: "ci",
  nodeTemplateId: "nt_pipeline",
  catalogKey: "pipeline",
  label: "CI",
  trigger: { type: "auto" },
  joinMode: "all",
  config: { poll_interval_sec: 20 },
  inputMap: {},
  kind: "builtin",
  icon: null,
  catalogName: "Pipeline",
  isBuiltin: true,
};

const field = {
  key: "max_fix_attempts",
  label: "Max fix attempts",
  type: "number",
  help: "How many fix agents may run when a pipeline fails.",
  min: 1,
  step: 1,
};

describe("PipelinePolicyFields", () => {
  it("switches between Watch Mode and a positive fix budget without exposing zero", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const view = render(
      <PipelinePolicyFields
        node={node}
        field={field}
        defaults={{ max_fix_attempts: 3 }}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("spinbutton", { name: "Max fix attempts" })).toHaveValue(3);
    await user.click(screen.getByRole("switch", { name: "Watch Mode" }));
    expect(onChange).toHaveBeenLastCalledWith({
      config: { poll_interval_sec: 20, max_fix_attempts: 0 },
    });

    view.rerender(
      <PipelinePolicyFields
        node={{ ...node, config: { poll_interval_sec: 20, max_fix_attempts: 0 } }}
        field={field}
        defaults={{ max_fix_attempts: 3 }}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole("switch", { name: "Watch Mode" })).toBeChecked();
    expect(screen.queryByRole("spinbutton", { name: "Max fix attempts" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Watch Mode" }));
    expect(onChange).toHaveBeenLastCalledWith({
      config: { poll_interval_sec: 20, max_fix_attempts: 3 },
    });
  });

  it.each([
    ["play_manual_jobs", "Play manual jobs"],
    ["auto_trigger_pipeline", "Start missing pipelines"],
  ])("renders %s as an accessible switch", async (key, label) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <ConfigFieldRow
        field={{ key, label, type: "boolean", help: "Pipeline behavior" }}
        value={undefined}
        defaultValue
        onChange={onChange}
      />,
    );

    const control = screen.getByRole("switch", { name: label });
    expect(control).toBeChecked();
    expect(control).toHaveAccessibleDescription("Pipeline behavior");
    await user.click(control);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});
