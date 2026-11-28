"use client";

import { useState } from "react";
import { Gauge, ListChecks, Wrench } from "lucide-react";
import type { BranchRow } from "@/types/flow";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import { TabsContent } from "@/components/ui/tabs";
import { PanelShell } from "../../components/shell/PanelShell";
import { useNodePanel } from "../../context";
import { GenericArtifact } from "../../artifacts/components/GenericArtifact";
import { PipelineStatusBody } from "../../artifacts/components/PipelineStatusBody";
import { PIPELINE_STATUS } from "../../artifacts/constants/pipelineStatus";
import { PIPELINE_TAB, type PipelineTab } from "../constants/tabs";
import { ControlledTabs } from "@/components/shared/ControlledTabs";
import { PANEL_TABS_LIST_CLASS } from "../../constants/tabs";
import { UsageArtifact } from "./tabs/UsageArtifact";
import { PipelineFooter } from "./PipelineFooter";

const PIPELINE_TABS = [
  { value: PIPELINE_TAB.RUNS, label: "Runs", icon: ListChecks },
  { value: PIPELINE_TAB.USAGE, label: "Usage", icon: Gauge },
] as const;

/**
 * The CI-gate panel: the pipeline status, the fix runs the gate performed,
 * and the manual re-check / retrigger actions (task 17 — retrigger presses
 * retry on the failed pipeline the gate recorded, through the panel-verb
 * door). Task 18: the status/progress body is the shared `PipelineStatusBody`
 * (the same view the `pipeline` artifact renderer shows). Phase 3 of
 * pipeline-external-watch.md: the footer grows the optional branch entry
 * point ("Watch branch" — H1, available with or without a flow MR) and the
 * status surfaces key off the output's honest recorded status, never the
 * node's terminal (H2 — watch mode and the MR-state release end `done`
 * without green CI).
 */
export default function PipelineView() {
  const { flow, node, action, actionPending, model } = useNodePanel();
  const [activeTab, setActiveTab] = useState<PipelineTab>(PIPELINE_TAB.RUNS);
  const [branch, setBranch] = useState("");
  // the engine's `PipelineOutput` restated client-side (no `lib/` imports):
  // `status` is the honest watched-pipeline status, `watchOnly`/`mrState`
  // carry the watch-mode / G4-release nuance
  const output = node.output as
    | { pipelineId?: number; status?: string; fixes?: number; watchOnly?: boolean; mrState?: string }
    | undefined;
  const hasMr = Boolean(flow.mrUrl) || (flow.branches ?? []).some((b: BranchRow) => b.mrUrl);
  const running = node.status === FLOW_STATUS.RUNNING;
  const done = node.status === FLOW_STATUS.DONE;
  // H2: green keys off the recorded pipeline status, not the node's terminal
  const green = output?.status === PIPELINE_STATUS.SUCCESS;

  const footer = running ? null : (
    <PipelineFooter
      done={done}
      hasMr={hasMr}
      status={output?.status}
      pipelineId={output?.pipelineId ?? null}
      fixes={output?.fixes ?? 0}
      watchOnly={output?.watchOnly === true}
      mrState={output?.mrState}
      branch={branch}
      onBranchChange={setBranch}
      action={action}
      model={model}
      pending={actionPending}
      onRetrigger={
        node.status === FLOW_STATUS.FAILED && output?.pipelineId != null
          ? () => action(FLOW_ACTION.RETRIGGER_PIPELINE, { nodeKey: node.nodeKey })
          : undefined
      }
    />
  );

  return (
    <PanelShell
      node={node}
      flow={flow}
      hideCost
      contentVariant="fullBleed"
      runningLabel="Waiting for a green pipeline — failures are fixed automatically…"
      footer={footer}
    >
      <ControlledTabs
        items={PIPELINE_TABS}
        value={activeTab}
        onValueChange={setActiveTab}
        ariaLabel="Pipeline views"
        variant="line"
        className="gap-0"
        listClassName={PANEL_TABS_LIST_CLASS}
      >
        <TabsContent value={PIPELINE_TAB.RUNS} className="px-5 pt-4 pb-4">
          <PipelineStatusBody
            green={green}
            status={output?.status}
            pipelineId={output?.pipelineId ?? null}
            fixes={output?.fixes ?? 0}
            history={<GenericArtifact node={node} kind="fix" icon={Wrench} empty="No pipeline fix runs yet." />}
          />
        </TabsContent>
        <TabsContent value={PIPELINE_TAB.USAGE} className="px-5 pt-4 pb-4">
          <UsageArtifact node={node} />
        </TabsContent>
      </ControlledTabs>
    </PanelShell>
  );
}
