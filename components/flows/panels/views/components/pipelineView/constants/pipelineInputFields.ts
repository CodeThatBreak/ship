import type { PipelineInputField } from "../types/pipelineInput";

/** Run-input contract for the modal; add future pipeline inputs here. */
export const PIPELINE_INPUT_FIELDS: readonly PipelineInputField[] = [
  {
    key: "branch",
    label: "Branch with an open MR",
    type: "text",
    description: "Leave blank to use the flow's default merge request.",
    placeholder: "feature/my-branch",
  },
  {
    key: "guidance",
    label: "Fix guidance",
    type: "textarea",
    description: "Optional instructions passed to automatic CI fix runs.",
    placeholder: "Explain what the fix agent should focus on.",
  },
];
