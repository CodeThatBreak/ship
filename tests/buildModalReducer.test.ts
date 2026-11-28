import { describe, expect, it } from "vitest";
import { BUILD_MODAL_ACTION } from "@/components/tasks/buildModal/constants/buildModalActions";
import {
  buildModalReducer,
  createInitialBuildModalState,
} from "@/components/tasks/buildModal/reducer/buildModalReducer";
import type { BuildModalState } from "@/components/tasks/buildModal/types/buildModal";
import type { BuildModalAction } from "@/components/tasks/buildModal/types/buildModalActions";
import { RUN_MODE } from "@/constants/execution";
import { prefillStartContractValues } from "@/modules/startContract/utils";
import type {
  StartContractField,
  StartContractValidationFailure,
} from "@/modules/startContract/types";

const defaults = {
  defaultMode: RUN_MODE.CLOUD,
  defaultTemplateId: "template-a",
} as const;

const fieldsA: StartContractField[] = [
  { key: "branch", type: "string", required: false, default: "main" },
  { key: "enabled", type: "boolean", required: false, default: true },
];

const fieldsB: StartContractField[] = [
  { key: "ticket", type: "string", required: false, default: "DEMO-142" },
];

function changeStartValue(
  state: BuildModalState,
  templateId: string,
  fields: StartContractField[],
  fieldKey: string,
  value: unknown,
): BuildModalState {
  const action: BuildModalAction = {
    type: BUILD_MODAL_ACTION.START_VALUE_CHANGED,
    templateId,
    fields,
    fieldKey,
    value,
  };
  return buildModalReducer(state, action);
}

describe("buildModalReducer", () => {
  it("creates the initial state from the modal defaults", () => {
    expect(createInitialBuildModalState(defaults)).toStrictEqual({
      repoId: "",
      executionMode: RUN_MODE.CLOUD,
      templateId: "template-a",
      startValuesByTemplate: {},
      startError: null,
    });
  });

  it("updates repository and execution mode without changing other state", () => {
    const initial = createInitialBuildModalState(defaults);
    const repoSelected = buildModalReducer(initial, {
      type: BUILD_MODAL_ACTION.REPO_SELECTED,
      repoId: "repo-1",
    });
    const modeSelected = buildModalReducer(repoSelected, {
      type: BUILD_MODAL_ACTION.EXECUTION_MODE_SELECTED,
      executionMode: RUN_MODE.LOCAL,
    });

    expect(modeSelected).toStrictEqual({
      ...initial,
      repoId: "repo-1",
      executionMode: RUN_MODE.LOCAL,
    });
  });

  it("selects a template and clears the current start error", () => {
    const failure: StartContractValidationFailure = {
      ok: false,
      error: "branch is required",
      fieldKey: "branch",
    };
    const initial: BuildModalState = {
      ...createInitialBuildModalState(defaults),
      repoId: "repo-1",
      startError: failure,
    };

    const selected = buildModalReducer(initial, {
      type: BUILD_MODAL_ACTION.TEMPLATE_SELECTED,
      templateId: "template-b",
    });

    expect(selected).toStrictEqual({
      ...initial,
      templateId: "template-b",
      startError: null,
    });
  });

  it("retains prefilled and edited values independently for each template", () => {
    const initial: BuildModalState = {
      ...createInitialBuildModalState(defaults),
      startValuesByTemplate: {
        "template-a": prefillStartContractValues(fieldsA),
      },
    };
    const changedA = changeStartValue(
      initial,
      "template-a",
      fieldsA,
      "branch",
      "feature/build-modal",
    );
    const selectedB = buildModalReducer(changedA, {
      type: BUILD_MODAL_ACTION.TEMPLATE_SELECTED,
      templateId: "template-b",
    });
    const changedB = changeStartValue(
      selectedB,
      "template-b",
      fieldsB,
      "ticket",
      "DEMO-201",
    );
    const selectedA = buildModalReducer(changedB, {
      type: BUILD_MODAL_ACTION.TEMPLATE_SELECTED,
      templateId: "template-a",
    });
    const changedAAgain = changeStartValue(
      selectedA,
      "template-a",
      fieldsA,
      "enabled",
      false,
    );

    expect(changedAAgain.startValuesByTemplate).toStrictEqual({
      "template-a": { branch: "feature/build-modal", enabled: false },
      "template-b": { ticket: "DEMO-201" },
    });
    expect(initial.startValuesByTemplate).toStrictEqual({
      "template-a": { branch: "main", enabled: true },
    });
  });

  it("prefills a template's contract defaults on its first value change", () => {
    const initial = createInitialBuildModalState(defaults);
    const changed = changeStartValue(
      initial,
      "template-a",
      fieldsA,
      "branch",
      "release",
    );

    expect(changed.startValuesByTemplate).toStrictEqual({
      "template-a": { branch: "release", enabled: true },
    });
  });

  it("clears an error for the changed field", () => {
    const failure: StartContractValidationFailure = {
      ok: false,
      error: "branch is required",
      fieldKey: "branch",
    };
    const initial: BuildModalState = {
      ...createInitialBuildModalState(defaults),
      startError: failure,
    };

    const changed = changeStartValue(
      initial,
      "template-a",
      fieldsA,
      "branch",
      "release",
    );

    expect(changed.startError).toBeNull();
  });

  it("clears a contract-level error when any start value changes", () => {
    const failure: StartContractValidationFailure = {
      ok: false,
      error: "payload carries fields outside the contract",
    };
    const initial: BuildModalState = {
      ...createInitialBuildModalState(defaults),
      startError: failure,
    };

    const changed = changeStartValue(
      initial,
      "template-a",
      fieldsA,
      "enabled",
      false,
    );

    expect(changed.startError).toBeNull();
  });

  it("retains an error that belongs to a different field", () => {
    const failure: StartContractValidationFailure = {
      ok: false,
      error: "enabled must be a boolean",
      fieldKey: "enabled",
    };
    const initial: BuildModalState = {
      ...createInitialBuildModalState(defaults),
      startError: failure,
    };

    const changed = changeStartValue(
      initial,
      "template-a",
      fieldsA,
      "branch",
      "release",
    );

    expect(changed.startError).toBe(failure);
  });

  it("stores the whole validation failure and clears it explicitly", () => {
    const failure: StartContractValidationFailure = {
      ok: false,
      error: "branch must be a string (got number)",
      fieldKey: "branch",
    };
    const initial = createInitialBuildModalState(defaults);
    const failed = buildModalReducer(initial, {
      type: BUILD_MODAL_ACTION.START_VALIDATION_FAILED,
      failure,
    });

    expect(failed.startError).toBe(failure);

    const cleared = buildModalReducer(failed, {
      type: BUILD_MODAL_ACTION.START_ERROR_CLEARED,
    });

    expect(cleared).toStrictEqual(initial);
  });
});
