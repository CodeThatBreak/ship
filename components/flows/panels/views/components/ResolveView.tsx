'use client';

import { useCallback, useEffect, useState } from 'react';
import { resolveClockLabel } from '../../utils/resolveClockLabel';
import { CheckCheck, Clock, Gauge } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { TabsContent } from '@/components/ui/tabs';
import { PanelShell } from '../../components/shell/PanelShell';
import { WorktreeStepCard } from '../../worktree/components/WorktreeStepCard';
import { GenericArtifact } from '../../artifacts/components/GenericArtifact';
import { useNodePanel } from '../../context';
import { BranchInputDialog } from '../../components/shared/BranchInputDialog';
import { FLOW_ACTION, FLOW_STATUS } from '@/constants/flow';
import { RESOLVE_DIALOG_COPY } from '../constants/resolveDialogCopy';
import { RESOLVE_TAB, type ResolveTab } from '../constants/tabs';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { PANEL_TABS_LIST_CLASS } from '../../constants/tabs';
import { UsageArtifact } from './tabs/UsageArtifact';

const RESOLVE_TABS = [
  { value: RESOLVE_TAB.RESULT, label: 'Result', icon: CheckCheck },
  { value: RESOLVE_TAB.USAGE, label: 'Usage', icon: Gauge },
] as const;

/**
 * The comment-resolution panel: the queued auto-resolve clock (the debounced
 * comment wait), the resolve runs, and the manual resolve action.
 */
export default function ResolveView() {
  const { flow, node, actionAsync, actionPending, resetAction, model } = useNodePanel();
  const [activeTab, setActiveTab] = useState<ResolveTab>(RESOLVE_TAB.RESULT);
  const [dialogOpen, setDialogOpen] = useState(false);
  const running = node.status === FLOW_STATUS.RUNNING;

  // the queue's actual start time — "resolve queued for 14:32"; while the
  // quiet period has already elapsed it flips to a "waiting on the gate" line
  const scheduledAt: number | null = flow.resolveScheduleAt ?? null;
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
  }, [scheduledAt]);
  const clock = running || nowMs === null ? null : resolveClockLabel(scheduledAt, nowMs);

  // the dialog's submit: the optional branch trims to absent (the engine's
  // `branch` passthrough resolves the flow-level MR when unnamed)
  const submitResolve = useCallback(
    async (branch: string) => {
      resetAction();
      await actionAsync(FLOW_ACTION.RESOLVE, {
        model: model || undefined,
        branch: branch.trim() || undefined,
      });
      setDialogOpen(false);
    },
    [actionAsync, model, resetAction]
  );

  const footer = !running ? (
    <>
      <span className="text-xs text-muted-foreground">
        Fix every open MR comment with an agent, then close the discussions.
      </span>
      <div className="flex-1" />
      <Button onClick={() => setDialogOpen(true)} disabled={actionPending}>
        {actionPending ? <Spinner className="size-3.5" /> : <CheckCheck size={14} />} Resolve comments
      </Button>
    </>
  ) : null;

  return (
    <PanelShell
      node={node}
      flow={flow}
      hideCost
      contentVariant="fullBleed"
      runningLabel="Agent is fixing open comments…"
      footer={footer}
    >
      {/* the ensure's phase card (self-gating — hidden without worktree events) */}
      <WorktreeStepCard />
      <BranchInputDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={RESOLVE_DIALOG_COPY.title}
        description={RESOLVE_DIALOG_COPY.description}
        submitLabel={RESOLVE_DIALOG_COPY.submit}
        submittingLabel={RESOLVE_DIALOG_COPY.submitting}
        branchAriaLabel={RESOLVE_DIALOG_COPY.branchAriaLabel}
        branchPlaceholder={RESOLVE_DIALOG_COPY.branchPlaceholder}
        errorTitle={RESOLVE_DIALOG_COPY.errorTitle}
        pending={running || actionPending}
        icon={CheckCheck}
        onSubmit={submitResolve}
      />
      <ControlledTabs
        items={RESOLVE_TABS}
        value={activeTab}
        onValueChange={setActiveTab}
        ariaLabel="Resolve views"
        variant="line"
        className="gap-0"
        listClassName={PANEL_TABS_LIST_CLASS}
      >
        <TabsContent value={RESOLVE_TAB.RESULT} className="px-5 pt-4 pb-4">
          {clock && (
            <div className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock size={12} />
              {clock === 'pipeline-gated' ? (
                'Auto-resolve is queued. It starts once the pipeline passes.'
              ) : (
                <>
                  Auto-resolve of open comments starts at <span className="font-medium text-foreground">{clock}</span>{' '}
                  (after the waiting period, once the pipeline passes).
                </>
              )}
            </div>
          )}
          <GenericArtifact node={node} kind="resolve" icon={CheckCheck} empty="Nothing resolved yet." />
        </TabsContent>
        <TabsContent value={RESOLVE_TAB.USAGE} className="px-5 pt-4 pb-4">
          <UsageArtifact node={node} />
        </TabsContent>
      </ControlledTabs>
    </PanelShell>
  );
}
