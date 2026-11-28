"use client";

import { useMemo, useReducer } from "react";
import { parseStartContract, validateAgainstContract } from "@/modules/startContract/utils";
import { errorMessageOf } from "@/hooks/fetchJson";
import { FLOW_ACTION } from "@/constants/flow";
import { useNodePanel } from "../../../../context";
import { START_VIEW_ACTION } from "../constants/startViewActions";
import { createInitialStartViewState, startViewReducer } from "../reducer/startViewReducer";
import type { StartValuesDialogResult } from "../types/startView";

/** Reducer, validation, submission, and dialog behavior for Start values. */
export function useStartValuesDialog(): StartValuesDialogResult {
  const { flow, node, actionAsync, actionPending, resetAction } = useNodePanel();
  const fields = useMemo(() => parseStartContract(node.config ?? {}), [node.config]);
  const [state, onAction] = useReducer(
    startViewReducer,
    { node, fields, flowStartValues: flow.startValues },
    createInitialStartViewState,
  );
  const { values, dialogOpen, validationError, submissionError } = state;

  const validation = useMemo(() => validateAgainstContract(fields, values), [fields, values]);
  const needsInput = !validation.ok;
  const missingRequiredCount = fields.filter(
    (field) =>
      field.required &&
      (values[field.key] === undefined ||
        values[field.key] === null ||
        values[field.key] === ""),
  ).length;

  const runStart = async (input: Record<string, unknown>) => {
    onAction({ type: START_VIEW_ACTION.SUBMISSION_STARTED });
    resetAction();
    try {
      await actionAsync(FLOW_ACTION.RUN_NODE, {
        nodeKey: node.nodeKey,
        input: fields.length ? input : undefined,
      });
      onAction({ type: START_VIEW_ACTION.SUBMISSION_SUCCEEDED });
    } catch (error) {
      onAction({
        type: START_VIEW_ACTION.SUBMISSION_FAILED,
        message: errorMessageOf(error) ?? "The flow could not be started. Try again.",
      });
    }
  };

  const openValuesDialog = () => {
    if (actionPending) return;
    onAction({
      type: START_VIEW_ACTION.VALUES_DIALOG_OPENED,
      failure: validation.ok ? null : validation,
    });
  };

  const handleStart = () => {
    if (actionPending) return;
    if (!validation.ok) {
      openValuesDialog();
      return;
    }
    void runStart(validation.values);
  };

  const setValue = (key: string, value: unknown) => {
    onAction({ type: START_VIEW_ACTION.START_VALUE_CHANGED, key, value });
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (actionPending) return;
    onAction({ type: START_VIEW_ACTION.VALUES_DIALOG_OPEN_CHANGED, open });
  };

  return {
    controller: {
      node,
      flow,
      fields,
      actionPending,
      needsInput,
      missingRequiredCount,
      start: handleStart,
      open: openValuesDialog,
    },
    dialogProps: {
      open: dialogOpen,
      onOpenChange: handleDialogOpenChange,
      fields,
      values,
      onChange: setValue,
      validationError,
      submissionError,
      submitting: actionPending,
      onSubmit: handleStart,
    },
  };
}
