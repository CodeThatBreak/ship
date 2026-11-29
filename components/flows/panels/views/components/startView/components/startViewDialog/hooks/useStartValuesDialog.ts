'use client';

import { useCallback, useMemo } from 'react';
import { parseStartContract, validateAgainstContract } from '@/modules/startContract/utils';
import type { StartContractValidationFailure } from '@/modules/startContract/types';
import { errorMessageOf } from '@/hooks/fetchJson';
import { useFormState, type FormValidationResult } from '@/hooks/useFormState';
import { useToggleVisibility } from '@/hooks/useToggleVisibility';
import { FLOW_ACTION } from '@/constants/flow';
import { useNodePanel } from '../../../../../../context';
import { prefillStartValues } from '../../../../../utils/startValues';
import { getMissingRequiredFieldsCount } from '../../../utils/getMissingRequiredFields';

const START_SUBMISSION_ERROR = 'The flow could not be started. Try again.';

function getStartSubmissionErrorMessage(error: unknown): string {
  return errorMessageOf(error) ?? START_SUBMISSION_ERROR;
}

/** Start contract validation, submission, and dialog behavior. */
export function useStartValuesDialog() {
  const { flow, node, actionAsync, actionPending, resetAction } = useNodePanel();
  const { isVisible: dialogOpen, show: showDialog, hide: hideDialog } = useToggleVisibility();
  const fields = useMemo(() => parseStartContract(node.config ?? {}), [node.config]);
  const initialValues = useMemo(
    () => prefillStartValues(node, fields, flow.startValues),
    [fields, flow.startValues, node]
  );
  const validate = useCallback(
    (values: Record<string, unknown>): FormValidationResult<Record<string, unknown>, StartContractValidationFailure> => {
      const result = validateAgainstContract(fields, values);
      return result.ok ? result : { ok: false, error: result };
    },
    [fields]
  );
  const submitValues = useCallback(async (input: Record<string, unknown>) => {
    resetAction();
    await actionAsync(FLOW_ACTION.RUN_NODE, {
      nodeKey: node.nodeKey,
      input: fields.length ? input : undefined,
    });
    hideDialog();
  }, [actionAsync, fields.length, hideDialog, node.nodeKey, resetAction]);
  const form = useFormState<Record<string, unknown>, StartContractValidationFailure>({
    initialValues,
    validate,
    onSubmit: submitValues,
    getErrorMessage: getStartSubmissionErrorMessage,
  });
  const isSubmitting = actionPending || form.isSubmitting;

  const openValuesDialog = () => {
    if (isSubmitting) return;
    form.validateForm();
    showDialog();
  };

  const handleStart = () => {
    if (isSubmitting) return;
    if (!form.validation.ok) {
      openValuesDialog();
      return;
    }
    void form.submit();
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (isSubmitting) return;
    if (open) {
      showDialog();
      return;
    }
    hideDialog();
    form.clearErrors();
  };

  return {
    node,
    flow,
    fields,
    actionPending: isSubmitting,
    needsInput: !form.validation.ok,
    missingRequiredCount: getMissingRequiredFieldsCount(fields, form.values),
    start: handleStart,
    open: openValuesDialog,
    dialogOpen,
    onDialogOpenChange: handleDialogOpenChange,
    formState: { ...form, isSubmitting },
  };
}
