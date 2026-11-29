"use client";

import { useCallback, useMemo } from "react";
import { useNodePanel } from "@/components/flows/panels/context";
import { pipelineCheckPayload } from "@/components/flows/panels/views/utils/pipelineCheckPayload";
import { FLOW_ACTION } from "@/constants/flow";
import {
  useFormState,
  type FormValidationResult,
} from "@/hooks/useFormState";
import type {
  PipelineInputFormError,
  PipelineInputFormState,
  PipelineInputValues,
} from "../../../types/pipelineInput";
import {
  initialPipelineInputValues,
  validatePipelineInput,
} from "../../../utils/pipelineInputValues";

/** Run-input draft, validation, and submission for the pipeline modal. */
export function usePipelineInputForm({
  targetBranch,
  needsBranchSelection,
  onSaved,
}: {
  targetBranch: string;
  needsBranchSelection: boolean;
  onSaved: () => void;
}): PipelineInputFormState {
  const { node, actionAsync, actionPending, resetAction, model } = useNodePanel();
  const initialValues = useMemo(
    () => initialPipelineInputValues(node, targetBranch),
    [node, targetBranch],
  );
  const resetKey = useMemo(() => JSON.stringify(initialValues), [initialValues]);

  const validate = useCallback(
    (
      values: PipelineInputValues,
    ): FormValidationResult<PipelineInputValues, PipelineInputFormError> =>
      validatePipelineInput(values, needsBranchSelection),
    [needsBranchSelection],
  );

  const submitInput = useCallback(
    async (values: PipelineInputValues) => {
      resetAction();
      await actionAsync(
        FLOW_ACTION.PIPELINE,
        pipelineCheckPayload(model, values),
      );
      onSaved();
    },
    [actionAsync, model, onSaved, resetAction],
  );

  const form = useFormState<PipelineInputValues, PipelineInputFormError>({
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
