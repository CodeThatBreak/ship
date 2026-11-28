import { describe, expect, it } from "vitest";
import type { StartContractField, StartContractValidationFailure } from "@/modules/startContract/types";
import type { Node } from "@/types/flow";
import { START_VIEW_ACTION } from "@/components/flows/panels/views/components/startView/constants/startViewActions";
import {
  createInitialStartViewState,
  startViewReducer,
} from "@/components/flows/panels/views/components/startView/reducer/startViewReducer";

const fields: StartContractField[] = [
  { key: "branchName", label: "Branch name", type: "string", required: true, default: "feature/default" },
  { key: "count", label: "Count", type: "number", required: false, default: 1 },
];

const node: Node = {
  id: "node_start",
  nodeKey: "start",
  type: "start",
  status: "pending",
  input: { count: 0 },
  config: { contract: fields },
  artifacts: [],
};

const failure: StartContractValidationFailure = {
  ok: false,
  fieldKey: "branchName",
  error: "Branch name is required",
};

describe("startViewReducer", () => {
  it("prefills node values over flow values and preserves zero", () => {
    const state = createInitialStartViewState({
      node,
      fields,
      flowStartValues: { branchName: "feature/flow", count: 4 },
    });

    expect(state.values).toEqual({ branchName: "feature/flow", count: 0 });
    expect(state.dialogOpen).toBe(false);
  });

  it("clears field errors on edit and resets dialog errors on close", () => {
    const opened = startViewReducer(createInitialStartViewState({ node, fields }), {
      type: START_VIEW_ACTION.VALUES_DIALOG_OPENED,
      failure,
    });
    expect(opened.dialogOpen).toBe(true);
    expect(opened.validationError).toEqual(failure);

    const edited = startViewReducer(opened, {
      type: START_VIEW_ACTION.START_VALUE_CHANGED,
      key: "branchName",
      value: "feature/edited",
    });
    expect(edited.values.branchName).toBe("feature/edited");
    expect(edited.validationError).toBeNull();

    const failedSubmission = startViewReducer(edited, {
      type: START_VIEW_ACTION.SUBMISSION_FAILED,
      message: "Start failed",
    });
    const closed = startViewReducer(failedSubmission, {
      type: START_VIEW_ACTION.VALUES_DIALOG_OPEN_CHANGED,
      open: false,
    });
    expect(closed.dialogOpen).toBe(false);
    expect(closed.submissionError).toBeNull();
  });

  it("closes the dialog after a successful submission", () => {
    const opened = startViewReducer(createInitialStartViewState({ node, fields }), {
      type: START_VIEW_ACTION.VALUES_DIALOG_OPENED,
      failure,
    });
    const succeeded = startViewReducer(opened, {
      type: START_VIEW_ACTION.SUBMISSION_SUCCEEDED,
    });

    expect(succeeded.dialogOpen).toBe(false);
    expect(succeeded.validationError).toBeNull();
  });
});
