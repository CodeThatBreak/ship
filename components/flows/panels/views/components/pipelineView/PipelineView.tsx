"use client";

import { Info, Settings2 } from "lucide-react";
import { PanelShell } from "@/components/flows/panels/components/shell/PanelShell";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { PipelineConfigDialog } from "./components/configDialog/PipelineConfigDialog";
import { PipelineFooter } from "./components/PipelineFooter";
import { PipelineInputDialog } from "./components/inputDialog/PipelineInputDialog";
import { PipelineViewContent } from "./components/PipelineViewContent";
import {
  PIPELINE_VIEW_CONTENT_VARIANT,
  PIPELINE_VIEW_PHASE,
} from "./constants/pipelineViewPhases";
import { usePipelineView } from "./hooks/usePipelineView";

/** Thin composition for the CI gate's state, results, actions, and dialogs. */
export default function PipelineView() {
  const {
    node,
    flow,
    config,
    output,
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
  } = usePipelineView();

  const terminal =
    phase === PIPELINE_VIEW_PHASE.SUCCEEDED
    || phase === PIPELINE_VIEW_PHASE.FAILED
    || phase === PIPELINE_VIEW_PHASE.COMPLETED;
  const waiting = phase === PIPELINE_VIEW_PHASE.WAITING;
  const awaitingApproval = phase === PIPELINE_VIEW_PHASE.AWAITING_APPROVAL;
  const approved = phase === PIPELINE_VIEW_PHASE.APPROVED;
  const footer = terminal || waiting || awaitingApproval || approved ? (
    <PipelineFooter
      phase={phase}
      hasMr={hasMr}
      output={output}
      onOpenInput={openInput}
      onRetrigger={canRetrigger ? retriggerPipeline : undefined}
      onApprove={awaitingApproval ? approveGate : undefined}
      onCancel={waiting || awaitingApproval ? cancelGate : undefined}
      pending={actionPending}
    />
  ) : null;

  return (
    <>
      <PanelShell
        node={node}
        flow={flow}
        hideCost
        contentVariant={PIPELINE_VIEW_CONTENT_VARIANT[phase]}
        runningLabel={runningLabel}
        runningActionLabel="Stop gate"
        failedRetryLabel="Replay last input"
        actionRetryLabel="Retry last action"
        forceRunningState
        footer={footer}
        headerEnd={canConfigure ? (
          <Button variant="ghost" size="sm" onClick={openConfig} disabled={actionPending}>
            <Settings2 size={14} /> Configure
          </Button>
        ) : undefined}
      >
        {retriggerMessage && (
          <div className="px-5 pt-4">
            <Alert role="status" className="mb-0 border-info/20 bg-info/10 text-info">
              <Info size={16} className="shrink-0" />
              <span className="flex-1 text-[12.5px]">{retriggerMessage}</span>
            </Alert>
          </div>
        )}
        <PipelineViewContent
          node={node}
          flow={flow}
          config={config}
          targetBranch={targetBranch}
          phase={phase}
          output={output}
          hasMr={hasMr}
          branchRequirement={branchRequirement}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onOpenInput={openInput}
          pending={actionPending}
        />
      </PanelShell>
      {configOpen && (
        <PipelineConfigDialog
          open={configOpen}
          onOpenChange={onConfigOpenChange}
          form={configForm}
        />
      )}
      {inputOpen && (
        <PipelineInputDialog
          open={inputOpen}
          onOpenChange={onInputOpenChange}
          form={inputForm}
          config={config}
          isRerun={isRerun}
        />
      )}
    </>
  );
}
