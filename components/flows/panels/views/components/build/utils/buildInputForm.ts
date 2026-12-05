import type { ActionPayload } from "../../../../context";
import type { Node } from "@/types/flow";
import type { FormValidationResult } from "@/hooks/useFormState";
import {
  BUILD_INPUT_FIELD_KEY,
  BUILD_PLAN_REQUIRED_MESSAGE,
} from "../constants/buildInputFields";
import type {
  BuildInputFormError,
  BuildInputValues,
} from "../types/buildInputForm";

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The recorded input prefills the dialog — a retry re-edits the last plan. */
export function initialBuildInputValues(node: Node): BuildInputValues {
  return {
    plan: stringValue(node.input?.plan),
    branch: stringValue(node.input?.branchName),
  };
}

/** The plan is the one required input (trim-compared); the branch is optional. */
export function validateBuildInput(
  values: BuildInputValues,
): FormValidationResult<BuildInputValues, BuildInputFormError> {
  if (!values.plan.trim()) {
    return {
      ok: false,
      error: {
        field: BUILD_INPUT_FIELD_KEY.PLAN,
        message: BUILD_PLAN_REQUIRED_MESSAGE,
      },
    };
  }
  return { ok: true, values };
}

/** The `run_node` payload: `input` is the payload itself (the manual path's
 *  contract) — the trimmed plan plus the optional named branch fact. */
export function buildRunPayload(
  nodeKey: string,
  values: BuildInputValues,
): ActionPayload {
  return {
    nodeKey,
    input: {
      plan: values.plan.trim(),
      branchName: values.branch.trim() || undefined,
    },
  };
}
