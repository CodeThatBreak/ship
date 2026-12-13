'use client';

import { useState } from 'react';
import { FileDiff, Gauge, GitMerge, ListChecks, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TabsContent } from '@/components/ui/tabs';
import { PanelShell } from '../../components/shell/PanelShell';
import { WorktreeStepCard } from '../../worktree/components/WorktreeStepCard';
import { useNodePanel } from '../../context';
import { BUILD_TAB, type BuildTab } from '../constants/tabs';
import { useBuildView } from './build/hooks/useBuildView';
import { BuildDiffContent } from './build/components/BuildDiffContent';
import { BuildStepsContent } from './build/components/BuildStepsContent';
import { BuildInputDialog } from './build/components/inputDialog/BuildInputDialog';
import { useBuildInputForm } from './build/components/inputDialog/hooks/useBuildInputForm';
import { BUILD_FOOTER_COPY } from './build/constants/buildFooterCopy';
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
  const { flow, node, action, events, actionPending } = useNodePanel();
  const [activeTab, setActiveTab] = useState<BuildTab>(BUILD_TAB.DIFF);
  const [inputOpen, setInputOpen] = useState(false);
  const model = useBuildView(flow, node, action, events);
  const inputForm = useBuildInputForm({ onSaved: () => setInputOpen(false) });

  const footer = (
    <>
      <span className="text-xs text-muted-foreground">
        {model.canApprove
          ? (model.mrError ?? BUILD_FOOTER_COPY.approve)
          : model.creatingMr
            ? BUILD_FOOTER_COPY.creatingMr
            : model.failed
              ? BUILD_FOOTER_COPY.failed
              : model.canStartBuild
                ? BUILD_FOOTER_COPY.pendingEmpty
                : flow.mrUrl
                  ? BUILD_FOOTER_COPY.mrCreated
                  : BUILD_FOOTER_COPY.diffPending}
      </span>
      <div className="flex-1" />
      {model.canStartBuild && (
        <Button onClick={() => setInputOpen(true)} disabled={actionPending} aria-label={BUILD_FOOTER_COPY.startBuild}>
          <Play size={14} /> {BUILD_FOOTER_COPY.startBuild}
        </Button>
      )}
      {model.canApprove && (
        <Button onClick={model.approve}>
          <GitMerge size={14} /> {model.mrError ? 'Retry: accept & create MR' : 'Accept & create MR'}
        </Button>
      )}
    </>
  );

  return (
    <>
      <PanelShell
        node={node}
        flow={flow}
        hideCost
        contentVariant="fullBleed"
        runningLabel="Agent is implementing the plan…"
        footer={footer}
      >
        {/* the ensure's phase card (self-gating — hidden without worktree events) */}
        <WorktreeStepCard />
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
      {inputOpen && <BuildInputDialog open={inputOpen} onOpenChange={setInputOpen} form={inputForm} />}
    </>
  );
}
