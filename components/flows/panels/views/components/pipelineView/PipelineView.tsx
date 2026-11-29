"use client";

import { Settings2 } from "lucide-react";
import { PanelShell } from "@/components/flows/panels/components/shell/PanelShell";
import { Button } from "@/components/ui/button";
import { FLOW_STATUS } from "@/constants/flow";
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
  } = usePipelineView();

  const terminal =
    phase === PIPELINE_VIEW_PHASE.SUCCEEDED
    || phase === PIPELINE_VIEW_PHASE.FAILED
    || phase === PIPELINE_VIEW_PHASE.COMPLETED;
  const done = node.status === FLOW_STATUS.DONE;
  const footer = terminal ? (
    <PipelineFooter
      done={done}
      hasMr={hasMr}
      output={output}
      onOpenInput={openInput}
      onRetrigger={canRetrigger ? retriggerPipeline : undefined}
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
        forceRunningState
        footer={footer}
        headerEnd={canConfigure ? (
          <Button variant="ghost" size="sm" onClick={openConfig} disabled={actionPending}>
            <Settings2 size={14} /> Configure
          </Button>
        ) : undefined}
      >
        <PipelineViewContent
          node={node}
          phase={phase}
          output={output}
          hasMr={hasMr}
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
          done={done}
        />
      )}
    </>
  );
}
