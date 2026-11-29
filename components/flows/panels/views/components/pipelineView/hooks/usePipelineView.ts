"use client";

import { useCallback, useMemo, useState } from "react";
import { useNodePanel } from "@/components/flows/panels/context";
import { FLOW_ACTION } from "@/constants/flow";
import { useToggleVisibility } from "@/hooks/useToggleVisibility";
import { PipelineConfigSchema } from "@/modules/pipelineConfig/schemas";
import { PIPELINE_TAB, type PipelineTab } from "@/components/flows/panels/views/constants/tabs";
import { usePipelineConfigForm } from "../components/configDialog/hooks/usePipelineConfigForm";
import { usePipelineInputForm } from "../components/inputDialog/hooks/usePipelineInputForm";
import { PIPELINE_VIEW_PHASE } from "../constants/pipelineViewPhases";
import { canRetriggerPipeline } from "../utils/canRetriggerPipeline";
import { getCurrentPipelineOutput } from "../utils/currentPipelineOutput";
import { hasFlowMr } from "../utils/flowMr";
import { parsePipelineOutput } from "../utils/pipelineOutput";
import { getPipelineTargetBranch, requiresBranchSelection } from "../utils/pipelineTarget";
import { getPipelineViewPhase } from "../utils/pipelineViewPhase";

/** State, target preservation, validation, and action wiring for PipelineView. */
export function usePipelineView() {
  const {
    flow,
    node,
    action,
    actionPending,
    resetAction,
  } = useNodePanel();
  const [activeTab, setActiveTab] = useState<PipelineTab>(PIPELINE_TAB.RUNS);
  const {
    isVisible: configOpen,
    show: showConfig,
    hide: hideConfig,
  } = useToggleVisibility();
  const {
    isVisible: inputOpen,
    show: showInput,
    hide: hideInput,
  } = useToggleVisibility();

  const config = useMemo(
    () => PipelineConfigSchema.parse(node.config ?? {}),
    [node.config],
  );
  const lastOutput = useMemo(
    () => parsePipelineOutput(node.output),
    [node.output],
  );
  const output = getCurrentPipelineOutput(node.status, lastOutput);
  const phase = getPipelineViewPhase(node.status, output);
  const targetBranch = getPipelineTargetBranch(node, lastOutput);
  const hasMr = hasFlowMr(flow);
  const needsBranchSelection = requiresBranchSelection(flow, targetBranch);
  const canConfigure =
    phase === PIPELINE_VIEW_PHASE.READY
    || phase === PIPELINE_VIEW_PHASE.FAILED;
  const canRetrigger = canRetriggerPipeline(phase, output);

  const configForm = usePipelineConfigForm({ config, onSaved: hideConfig });
  const inputForm = usePipelineInputForm({
    targetBranch,
    needsBranchSelection,
    onSaved: hideInput,
  });

  const retriggerPipeline = useCallback(() => {
    if (actionPending || !canRetrigger) return;
    resetAction();
    action(FLOW_ACTION.RETRIGGER_PIPELINE, { nodeKey: node.nodeKey });
  }, [action, actionPending, canRetrigger, node.nodeKey, resetAction]);

  const openConfig = useCallback(() => {
    if (actionPending) return;
    showConfig();
  }, [actionPending, showConfig]);

  const closeConfig = useCallback(() => {
    if (configForm.isSubmitting) return;
    hideConfig();
  }, [configForm.isSubmitting, hideConfig]);

  const onConfigOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        openConfig();
        return;
      }
      closeConfig();
    },
    [closeConfig, openConfig],
  );

  const openInput = useCallback(() => {
    if (actionPending) return;
    showInput();
  }, [actionPending, showInput]);

  const closeInput = useCallback(() => {
    if (inputForm.isSubmitting) return;
    hideInput();
  }, [hideInput, inputForm.isSubmitting]);

  const onInputOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        openInput();
        return;
      }
      closeInput();
    },
    [closeInput, openInput],
  );

  const runningLabel = config.max_fix_attempts === 0
    ? "Watching the pipeline — watch-only mode records the status without blocking…"
    : "Waiting for a green pipeline — failures are fixed automatically…";

  return {
    node,
    flow,
    config,
    output,
    phase,
    hasMr,
    activeTab,
    setActiveTab,
    actionPending,
    canConfigure,
    canRetrigger,
    retriggerPipeline,
    runningLabel,
    configOpen,
    onConfigOpenChange,
    openConfig,
    configForm,
    inputOpen,
    onInputOpenChange,
    openInput,
    inputForm,
  };
}
