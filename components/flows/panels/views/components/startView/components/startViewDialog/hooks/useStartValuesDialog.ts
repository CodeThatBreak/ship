'use client';

import { useCallback, useMemo } from 'react';
import {
  InvalidStartContractError,
  parseStartContract,
  validateAgainstContract,
} from '@/modules/startContract/utils';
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
  // a malformed declared contract (T28) must not crash the panel render: the
  // dialog shows no fields, and the start node's run gate fails loudly on
  // submit instead of silently publishing unvalidated values
  const fields = useMemo(() => {
    try {
      return parseStartContract(node.config ?? {});
    } catch (e: unknown) {
      if (e instanceof InvalidStartContractError) return [];
      throw e;
    }
  }, [node.config]);
  const initialValues = useMemo(
    () => prefillStartValues(node, fields, flow.startValues),
    [fields, flow.startValues, node]
  );
  const resetKey = useMemo(
    () => [node.nodeKey, node.config, node.input, flow.startValues].join(','),
    [flow.startValues, node.config, node.input, node.nodeKey]
  );
  const validate = useCallback(
    (
      values: Record<string, unknown>
    ): FormValidationResult<Record<string, unknown>, StartContractValidationFailure> => {
      const result = validateAgainstContract(fields, values);
      return result.ok ? result : { ok: false, error: result };
    },
    [fields]
  );
  const submitValues = useCallback(
    async (input: Record<string, unknown>) => {
      resetAction();
      await actionAsync(FLOW_ACTION.RUN_NODE, {
        nodeKey: node.nodeKey,
        input: fields.length ? input : undefined,
      });
      hideDialog();
    },
    [actionAsync, fields.length, hideDialog, node.nodeKey, resetAction]
  );
  const form = useFormState<Record<string, unknown>, StartContractValidationFailure>({
    initialValues,
    resetKey,
    validate,
    onSubmit: submitValues,
    getErrorMessage: getStartSubmissionErrorMessage,
  });
  const { clearErrors, submit, validateForm, validation } = form;
  const isSubmitting = actionPending || form.isSubmitting;

  const openValuesDialog = useCallback(() => {
    if (isSubmitting) return;
    validateForm();
    showDialog();
  }, [isSubmitting, showDialog, validateForm]);

  const handleStart = useCallback(() => {
    if (isSubmitting) return;
    if (!validation.ok) {
      openValuesDialog();
      return;
    }
    void submit();
  }, [isSubmitting, openValuesDialog, submit, validation.ok]);

  const handleDialogOpenChange = useCallback(
    (open: boolean) => {
      if (isSubmitting) return;
      if (open) {
        showDialog();
        return;
      }
      hideDialog();
      clearErrors();
    },
    [clearErrors, hideDialog, isSubmitting, showDialog]
  );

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
