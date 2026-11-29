"use client";

import { useCallback, useMemo } from "react";
import { FLOW_ACTION } from "@/constants/flow";
import { useNodePanel } from "@/components/flows/panels/context";
import {
  useFormState,
  type FormValidationResult,
} from "@/hooks/useFormState";
import {
  parsePipelineConfigForm,
  pipelineConfigToFormValues,
} from "@/modules/pipelineConfig/utils";
import type {
  PipelineConfig,
  PipelineConfigFormError,
  PipelineConfigFormValues,
} from "@/modules/pipelineConfig/types";
import type { PipelineConfigFormState } from "../../../types/pipelineConfigDialog";

/** Typed pipeline config draft, client validation, and snapshot submission. */
export function usePipelineConfigForm({
  config,
  onSaved,
}: {
  config: PipelineConfig;
  onSaved: () => void;
}): PipelineConfigFormState {
  const { node, actionAsync, actionPending, resetAction } = useNodePanel();
  const initialValues = useMemo(
    () => pipelineConfigToFormValues(config),
    [config],
  );
  const resetKey = useMemo(() => JSON.stringify(config), [config]);

  const validate = useCallback(
    (
      values: PipelineConfigFormValues,
    ): FormValidationResult<PipelineConfigFormValues, PipelineConfigFormError> => {
      const result = parsePipelineConfigForm(values);
      return result.ok
        ? { ok: true, values }
        : { ok: false, error: result.error };
    },
    [],
  );

  const submitConfig = useCallback(
    async (values: PipelineConfigFormValues) => {
      const parsed = parsePipelineConfigForm(values);
      if (!parsed.ok) return;
      resetAction();
      await actionAsync(FLOW_ACTION.SET_NODE_CONFIG, {
        nodeKey: node.nodeKey,
        config: parsed.values,
      });
      onSaved();
    },
    [actionAsync, node.nodeKey, onSaved, resetAction],
  );

  const form = useFormState<
    PipelineConfigFormValues,
    PipelineConfigFormError
  >({
    initialValues,
    resetKey,
    validate,
    onSubmit: submitConfig,
  });

  return {
    ...form,
    isSubmitting: actionPending || form.isSubmitting,
  };
}
