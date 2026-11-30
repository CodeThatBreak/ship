"use client";

import type { ReactNode } from "react";
import { ListChecks, Wrench } from "lucide-react";
import type { Node } from "@/types/flow";
import { ControlledTabs } from "@/components/shared/ControlledTabs";
import { EmptyHint } from "@/components/shared/EmptyHint";
import { TabsContent } from "@/components/ui/tabs";
import { GenericArtifact } from "@/components/flows/panels/artifacts/components/GenericArtifact";
import { PipelineStatusBody } from "@/components/flows/panels/artifacts/components/PipelineStatusBody";
import { PIPELINE_STATUS } from "@/components/flows/panels/artifacts/constants/pipelineStatus";
import { PANEL_TABS_LIST_CLASS } from "@/components/flows/panels/constants/tabs";
import { PIPELINE_TAB, type PipelineTab } from "@/components/flows/panels/views/constants/tabs";
import { UsageArtifact } from "@/components/flows/panels/views/components/tabs/UsageArtifact";
import { PIPELINE_VIEW_TABS } from "../constants/pipelineViewTabs";
import type { PipelineViewOutput } from "../types/pipelineOutput";

export interface PipelineResultsProps {
  node: Node;
  output: PipelineViewOutput | null;
  contextSummary: ReactNode;
  activeTab: PipelineTab;
  onTabChange: (tab: PipelineTab) => void;
}

export function PipelineResults({
  node,
  output,
  contextSummary,
  activeTab,
  onTabChange,
}: PipelineResultsProps) {
  const green = output !== null && output.status === PIPELINE_STATUS.SUCCESS;
  const status = output ? output.status : undefined;
  const pipelineId = output ? output.pipelineId : null;
  const fixes = output ? output.fixes : 0;

  return (
    <>
      <div className="px-5 pt-4">{contextSummary}</div>
      <ControlledTabs
        items={PIPELINE_VIEW_TABS}
        value={activeTab}
        onValueChange={onTabChange}
        ariaLabel="Pipeline views"
        variant="line"
        className="gap-0"
        listClassName={PANEL_TABS_LIST_CLASS}
      >
        <TabsContent value={PIPELINE_TAB.RUNS} className="px-5 pt-4 pb-4">
          {output === null && (
            <EmptyHint icon={ListChecks}>
              No current pipeline result is available. Review the activity feed for the latest run.
            </EmptyHint>
          )}
          <PipelineStatusBody
            green={green}
            status={status}
            pipelineId={pipelineId}
            fixes={fixes}
            history={
              <GenericArtifact
                node={node}
                kind="fix"
                icon={Wrench}
                empty="No pipeline fix runs yet."
              />
            }
          />
        </TabsContent>
        <TabsContent value={PIPELINE_TAB.USAGE} className="px-5 pt-4 pb-4">
          <UsageArtifact node={node} />
        </TabsContent>
      </ControlledTabs>
    </>
  );
}
