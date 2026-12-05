"use client";

import { useCallback, useMemo } from "react";
import { useNodePanel } from "../../../../../../context";
import { FLOW_ACTION } from "@/constants/flow";
import {
  useFormState,
  type FormValidationResult,
} from "@/hooks/useFormState";
import type {
  BuildInputFormError,
  BuildInputFormState,
  BuildInputValues,
} from "../../../types/buildInputForm";
import {
  buildRunPayload,
  initialBuildInputValues,
  validateBuildInput,
} from "../../../utils/buildInputForm";

/** Run-input draft, validation, and submission for the build modal. */
export function useBuildInputForm({
  onSaved,
}: {
  onSaved: () => void;
}): BuildInputFormState {
  const { node, actionAsync, actionPending, resetAction } = useNodePanel();
  const initialValues = useMemo(() => initialBuildInputValues(node), [node]);
  const resetKey = useMemo(() => JSON.stringify(initialValues), [initialValues]);

  const validate = useCallback(
    (
      values: BuildInputValues,
    ): FormValidationResult<BuildInputValues, BuildInputFormError> =>
      validateBuildInput(values),
    [],
  );

  const submitInput = useCallback(
    async (values: BuildInputValues) => {
      resetAction();
      await actionAsync(FLOW_ACTION.RUN_NODE, buildRunPayload(node.nodeKey, values));
      onSaved();
    },
    [actionAsync, node.nodeKey, onSaved, resetAction],
  );

  const form = useFormState<BuildInputValues, BuildInputFormError>({
    initialValues,
    resetKey,
    validate,
    onSubmit: submitInput,
  });

  return {
    ...form,
    isSubmitting: actionPending || form.isSubmitting,
  };
}
