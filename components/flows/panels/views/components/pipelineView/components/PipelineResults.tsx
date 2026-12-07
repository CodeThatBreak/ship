'use client';

import { Wrench } from 'lucide-react';
import type { Node } from '@/types/flow';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TabsContent } from '@/components/ui/tabs';
import { GenericArtifact } from '@/components/flows/panels/artifacts/components/GenericArtifact';
import { PipelineStatusBody } from '@/components/flows/panels/artifacts/components/PipelineStatusBody';
import { ARTIFACT_KIND } from '@/components/flows/panels/artifacts/constants/artifactKinds';
import { rendererForKind } from '@/components/flows/panels/artifacts/artifactRenderers';
import { PIPELINE_STATUS } from '@/components/flows/panels/artifacts/constants/pipelineStatus';
import { PANEL_TABS_LIST_CLASS } from '@/components/flows/panels/constants/tabs';
import { PIPELINE_TAB, type PipelineTab } from '@/components/flows/panels/views/constants/tabs';
import { UsageArtifact } from '@/components/flows/panels/views/components/tabs/UsageArtifact';
import { PIPELINE_VIEW_TABS } from '../constants/pipelineViewTabs';
import { PipelineStatusAlert } from './PipelineStatusAlert';
import type { PipelineViewOutput } from '../types/pipelineOutputTypes';

export interface PipelineResultsProps {
  node: Node;
  output: PipelineViewOutput | null;
  activeTab: PipelineTab;
  onTabChange: (tab: PipelineTab) => void;
  /** the recorded result is the previous run's — the status alert renders
   *  it neutrally labeled instead of a green claim (see PipelineStatusAlert) */
  previousRun?: boolean;
}

export function PipelineResults({ node, output, activeTab, onTabChange, previousRun = false }: PipelineResultsProps) {
  const green = output !== null && output.status === PIPELINE_STATUS.SUCCESS;
  const status = output ? output.status : undefined;
  const pipelineId = output ? output.pipelineId : null;
  const fixes = output ? output.fixes : 0;

  return (
    <>
      <div className="px-5 pt-4">
        <PipelineStatusAlert output={output} previousRun={previousRun} />
      </div>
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
          <PipelineStatusBody
            green={green}
            status={status}
            pipelineId={pipelineId}
            fixes={fixes}
            showStatus={false}
            history={
              <GenericArtifact
                node={node}
                kind={ARTIFACT_KIND.FIX}
                icon={Wrench}
                empty="No pipeline fix runs yet."
                renderer={rendererForKind(ARTIFACT_KIND.FIX)}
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
