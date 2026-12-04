"use client";

import { useCallback, useMemo, useState } from "react";
import { useNodePanel } from "@/components/flows/panels/context";
import { FLOW_ACTION } from "@/constants/flow";
import { useToggleVisibility } from "@/hooks/useToggleVisibility";
import { PipelineConfigSchema } from "@/modules/pipelineConfig/schemas";
import { isPipelineWatchMode } from "@/modules/pipelineConfig/pipelineMode";
import { PIPELINE_TAB, type PipelineTab } from "@/components/flows/panels/views/constants/tabs";
import { usePipelineConfigForm } from "../components/configDialog/hooks/usePipelineConfigForm";
import { usePipelineInputForm } from "../components/inputDialog/hooks/usePipelineInputForm";
import { PIPELINE_VIEW_PHASE } from "../constants/pipelineViewPhases";
import { canRetriggerPipeline } from "../utils/canRetriggerPipeline";
import { getCurrentPipelineOutput } from "../utils/currentPipelineOutput";
import { hasFlowMr } from "../utils/flowMr";
import { parsePipelineOutput } from "../utils/pipelineOutput";
import { getPipelineBranchRequirement, getPipelineTargetBranch } from "../utils/pipelineTarget";
import { getPipelineViewPhase } from "../utils/pipelineViewPhase";

/** State, target preservation, validation, and action wiring for PipelineView. */
export function usePipelineView() {
  const {
    flow,
    node,
    action,
    actionAsync,
    actionPending,
    resetAction,
  } = useNodePanel();
  const [activeTab, setActiveTab] = useState<PipelineTab>(PIPELINE_TAB.RUNS);
  const [retriggerRequest, setRetriggerRequest] = useState<{
    outputKey: string;
    pipelineId: number;
  } | null>(null);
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
  const outputKey = useMemo(() => output === null ? null : JSON.stringify(output), [output]);
  const phase = getPipelineViewPhase(node.status, output);
  const targetBranch = getPipelineTargetBranch(node, lastOutput);
  const hasMr = hasFlowMr(flow);
  const branchRequirement = getPipelineBranchRequirement(flow, targetBranch);
  const canConfigure =
    phase === PIPELINE_VIEW_PHASE.READY
    || phase === PIPELINE_VIEW_PHASE.FAILED
    || phase === PIPELINE_VIEW_PHASE.SUCCEEDED
    || phase === PIPELINE_VIEW_PHASE.COMPLETED;

  // A retrigger belongs to one recorded output. Ignore the local receipt once
  // the engine publishes a different output; never infer node success here.
  const activeRetriggerRequest = retriggerRequest?.outputKey === outputKey
    ? retriggerRequest
    : null;
  const canRetrigger = activeRetriggerRequest === null && canRetriggerPipeline(phase, output);
  const retriggerMessage = activeRetriggerRequest === null
    ? null
    : `Retry requested for pipeline #${activeRetriggerRequest.pipelineId}.`;

  const configForm = usePipelineConfigForm({ config, onSaved: hideConfig });
  const onInputSaved = useCallback(() => {
    hideInput();
    setActiveTab(PIPELINE_TAB.RUNS);
  }, [hideInput]);
  const inputForm = usePipelineInputForm({
    targetBranch,
    branchRequirement,
    maxFixAttempts: config.max_fix_attempts,
    onSaved: onInputSaved,
  });

  const retriggerPipeline = useCallback(async () => {
    if (actionPending || !canRetrigger || output === null) return;
    if (output.pipelineId === null || outputKey === null) return;
    const pipelineId = output.pipelineId;
    const requestedOutputKey = outputKey;
    resetAction();
    try {
      await actionAsync(FLOW_ACTION.RETRIGGER_PIPELINE, { nodeKey: node.nodeKey });
      setRetriggerRequest({ outputKey: requestedOutputKey, pipelineId });
      setActiveTab(PIPELINE_TAB.RUNS);
    } catch {
      // The shared mutation owns the visible action error and its retry action.
    }
  }, [actionAsync, actionPending, canRetrigger, node.nodeKey, output, outputKey, resetAction]);

  const approveGate = useCallback(() => {
    if (actionPending) return;
    resetAction();
    action(FLOW_ACTION.APPROVE_NODE, { nodeKey: node.nodeKey });
  }, [action, actionPending, node.nodeKey, resetAction]);

  const cancelGate = useCallback(() => {
    if (actionPending) return;
    resetAction();
    action(FLOW_ACTION.CANCEL, { nodeKey: node.nodeKey });
  }, [action, actionPending, node.nodeKey, resetAction]);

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

  const runningLabel = isPipelineWatchMode(config)
    ? "Watch Mode — recording CI status without automatic fixes; failures will not block the workflow…"
    : "Waiting for a green pipeline — failures are fixed automatically…";
  const isRerun = phase === PIPELINE_VIEW_PHASE.FAILED
    || phase === PIPELINE_VIEW_PHASE.SUCCEEDED
    || phase === PIPELINE_VIEW_PHASE.COMPLETED;

  return {
    node,
    flow,
    config,
    output,
    lastOutput,
    phase,
    targetBranch,
    hasMr,
    branchRequirement,
    activeTab,
    setActiveTab,
    actionPending,
    canConfigure,
    canRetrigger,
    retriggerPipeline,
    retriggerMessage,
    approveGate,
    cancelGate,
    isRerun,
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
