'use client';

import { useState } from 'react';
import { FileDiff, Gauge, GitMerge, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TabsContent } from '@/components/ui/tabs';
import { PanelShell } from '../../components/shell/PanelShell';
import { useNodePanel } from '../../context';
import { BUILD_TAB, type BuildTab } from '../constants/tabs';
import { useBuildView } from './build/hooks/useBuildView';
import { BuildDiffContent } from './build/components/BuildDiffContent';
import { BuildStepsContent } from './build/components/BuildStepsContent';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { PANEL_TABS_LIST_CLASS } from '../../constants/tabs';
import { UsageArtifact } from './tabs/UsageArtifact';

const BUILD_TABS = [
  { value: BUILD_TAB.DIFF, label: 'Code diff', icon: FileDiff },
  { value: BUILD_TAB.STEPS, label: 'Steps', icon: ListChecks },
  { value: BUILD_TAB.USAGE, label: 'Usage', icon: Gauge },
] as const;

/**
 * The build panel: the agent's diff, the structured plan checklist
 * progress, and the accept-and-create-MR action. "approved" means the user
 * clicked and the background task is running: MR creation first, then the
 * pipeline gate — the build stage stays in this busy state until the MR
 * exists. With the approval gate OFF, the same MR creation dispatches
 * automatically from `afterSuccess`: the node rests at `done` with no MR yet
 * (the same busy footer), and an interrupted or failed creation becomes a
 * visible `failed` node — the failure notice owns the retry, with no
 * approval prompt (node-trigger-approval-split plan §4.2/§4.3).
 */
export default function BuildView() {
  const { flow, node, action, events } = useNodePanel();
  const [activeTab, setActiveTab] = useState<BuildTab>(BUILD_TAB.DIFF);
  const model = useBuildView(flow, node, action, events);

  const footer = (
    <>
      <span className="text-xs text-muted-foreground">
        {model.canApprove
          ? (model.mrError ?? 'Review the diff, then create the merge request.')
          : model.creatingMr
            ? 'Creating the merge request — the pipeline stage starts once the MR exists.'
            : model.failed
              ? 'The build failed — retry from the failure notice above.'
              : flow.mrUrl
                ? 'Merge request created.'
                : 'The diff appears here once the build finishes.'}
      </span>
      <div className="flex-1" />
      {model.canApprove && (
        <Button onClick={model.approve}>
          <GitMerge size={14} /> {model.mrError ? 'Retry: accept & create MR' : 'Accept & create MR'}
        </Button>
      )}
    </>
  );

  return (
    <PanelShell
      node={node}
      flow={flow}
      hideCost
      contentVariant="fullBleed"
      runningLabel="Agent is implementing the plan…"
      footer={footer}
    >
      <ControlledTabs
        items={BUILD_TABS}
        value={activeTab}
        onValueChange={setActiveTab}
        ariaLabel="Build views"
        variant="line"
        className="gap-0"
        listClassName={PANEL_TABS_LIST_CLASS}
      >
        <TabsContent value={BUILD_TAB.DIFF} className="px-5 pt-4 pb-4">
          <BuildDiffContent flow={flow} action={action} model={model} />
        </TabsContent>
        <TabsContent value={BUILD_TAB.STEPS} className="px-5 pt-4 pb-4">
          <BuildStepsContent steps={flow.planSteps ?? []} flowId={flow.id} />
        </TabsContent>
        <TabsContent value={BUILD_TAB.USAGE} className="px-5 pt-4 pb-4">
          <UsageArtifact node={node} />
        </TabsContent>
      </ControlledTabs>
    </PanelShell>
  );
}
