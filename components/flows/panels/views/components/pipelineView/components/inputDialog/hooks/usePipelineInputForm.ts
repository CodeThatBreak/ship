"use client";

import { useCallback, useMemo } from "react";
import { useNodePanel } from "@/components/flows/panels/context";
import { pipelineCheckPayload } from "@/components/flows/panels/views/utils/pipelineCheckPayload";
import { FLOW_ACTION } from "@/constants/flow";
import {
  useFormState,
  type FormValidationResult,
} from "@/hooks/useFormState";
import {
  PIPELINE_BRANCH_REQUIREMENT,
  type PipelineBranchRequirement,
} from "../../../constants/pipelineBranchRequirement";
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
  branchRequirement,
  maxFixAttempts,
  onSaved,
}: {
  targetBranch: string;
  branchRequirement: PipelineBranchRequirement;
  maxFixAttempts: number;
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
      validatePipelineInput(values, branchRequirement),
    [branchRequirement],
  );

  const submitInput = useCallback(
    async (values: PipelineInputValues) => {
      resetAction();
      await actionAsync(
        FLOW_ACTION.PIPELINE,
        pipelineCheckPayload(node.nodeKey, model, values),
      );
      onSaved();
    },
    [actionAsync, model, node.nodeKey, onSaved, resetAction],
  );

  const form = useFormState<PipelineInputValues, PipelineInputFormError>({
    initialValues,
    resetKey,
    validate,
    onSubmit: submitInput,
  });
  let branchDescription = "Leave blank to use the flow's default merge request.";
  if (branchRequirement === PIPELINE_BRANCH_REQUIREMENT.AMBIGUOUS) {
    branchDescription = "Choose a branch; this flow has multiple merge requests.";
  } else if (branchRequirement === PIPELINE_BRANCH_REQUIREMENT.REQUIRED) {
    branchDescription = "Enter a branch with an open MR. No default merge request is available.";
  }

  return {
    ...form,
    isSubmitting: actionPending || form.isSubmitting,
    branchRequired: branchRequirement !== PIPELINE_BRANCH_REQUIREMENT.OPTIONAL,
    branchDescription,
    showFixGuidance: maxFixAttempts > 0,
  };
}
