'use client';

import { useCallback, useMemo, useState } from 'react';
import { ScanSearch, CheckCheck, MessageSquare, CircleAlert, Gauge } from 'lucide-react';
import { TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { PanelShell } from '../../components/shell/PanelShell';
import { useNodePanel } from '../../context';
import { useFlowComments } from '../../../hooks/useFlowComments';
import { BranchInputDialog } from '../../components/shared/BranchInputDialog';
import { FLOW_ACTION, FLOW_STATUS } from '@/constants/flow';
import { buildThreads } from '../../review/utils/buildThreads';
import { ThreadList } from '../../review/components/ThreadList';
import { ThreadListSkeleton } from '../../review/components/ThreadListSkeleton';
import { hasMrCoverage, hasResolveNode } from '../utils/reviewPanelGuards';
import { REVIEW_DIALOG_COPY } from '../constants/reviewDialogCopy';
import { REVIEW_TAB, type ReviewTab } from '../constants/tabs';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { PANEL_TABS_LIST_CLASS } from '../../constants/tabs';
import { UsageArtifact } from './tabs/UsageArtifact';

const REVIEW_TABS = [
  { value: REVIEW_TAB.COMMENTS, label: 'Comments', icon: MessageSquare },
  { value: REVIEW_TAB.USAGE, label: 'Usage', icon: Gauge },
] as const;

export default function ReviewView() {
  const { flow, node, action, actionAsync, actionPending, resetAction, model } = useNodePanel();
  const [activeTab, setActiveTab] = useState<ReviewTab>(REVIEW_TAB.COMMENTS);
  const [dialogOpen, setDialogOpen] = useState(false);

  // the inbox polls whenever the flow has any MR to read — the flow-level MR
  // or an adopted branch fact's (the poller ingests those comments either way)
  const coverage = hasMrCoverage(flow);
  const commentsQuery = useFlowComments(flow.id, coverage);
  const comments = useMemo(() => commentsQuery.data ?? [], [commentsQuery.data]);

  const threads = useMemo(() => buildThreads(comments), [comments]);
  const openThreads = threads.filter(t => t.open && t.resolvable);

  const running = node.status === FLOW_STATUS.RUNNING;
  const commentIssue = commentsQuery.isLoading || commentsQuery.isError;

  // the dialog's submit: the optional branch trims to absent (the engine's
  // `branch` passthrough resolves the flow-level MR when unnamed)
  const submitReview = useCallback(
    async (branch: string) => {
      resetAction();
      await actionAsync(FLOW_ACTION.REVIEW, {
        model: model || undefined,
        branch: branch.trim() || undefined,
      });
      setDialogOpen(false);
    },
    [actionAsync, model, resetAction]
  );

  const runReviewButton = (
    <Button onClick={() => setDialogOpen(true)} disabled={running}>
      {running ? (
        <>
          <Spinner /> Reviewing…
        </>
      ) : (
        <>
          <ScanSearch size={14} /> Run AI review
        </>
      )}
    </Button>
  );

  const footer = flow.mrIid ? (
    <>
      <span className="text-xs text-muted-foreground">
        {openThreads.length > 0
          ? `${openThreads.length} open thread${openThreads.length > 1 ? 's' : ''} to resolve.`
          : 'No open threads — the MR is clean.'}
      </span>
      <div className="flex-1" />
      {openThreads.length > 0 && hasResolveNode(flow) && (
        <Button onClick={() => action(FLOW_ACTION.RESOLVE, { model: model || undefined })}>
          <CheckCheck size={14} /> Resolve {openThreads.length} open comment{openThreads.length > 1 ? 's' : ''}
        </Button>
      )}
      {runReviewButton}
    </>
  ) : (
    <>
      <span className="text-xs text-muted-foreground">Review a branch with an open MR — the flow adopts it.</span>
      <div className="flex-1" />
      {runReviewButton}
    </>
  );

  return (
    <PanelShell
      node={node}
      hideCost
      contentVariant="fullBleed"
      runningLabel="Agent is reviewing the merge request…"
      footer={footer}
    >
      <BranchInputDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={REVIEW_DIALOG_COPY.title}
        description={REVIEW_DIALOG_COPY.description}
        submitLabel={REVIEW_DIALOG_COPY.submit}
        submittingLabel={REVIEW_DIALOG_COPY.submitting}
        branchAriaLabel={REVIEW_DIALOG_COPY.branchAriaLabel}
        branchPlaceholder={REVIEW_DIALOG_COPY.branchPlaceholder}
        errorTitle={REVIEW_DIALOG_COPY.errorTitle}
        pending={running || actionPending}
        icon={ScanSearch}
        onSubmit={submitReview}
      />
      <ControlledTabs
        items={REVIEW_TABS}
        value={activeTab}
        onValueChange={setActiveTab}
        ariaLabel="Review views"
        variant="line"
        className="gap-0"
        listClassName={PANEL_TABS_LIST_CLASS}
      >
        <TabsContent value={REVIEW_TAB.COMMENTS} className="px-5 pt-4 pb-4">
          {!coverage && <p className="text-muted-foreground">Review runs after the merge request is created.</p>}

          {coverage && commentsQuery.isLoading && <ThreadListSkeleton />}

          {coverage && commentsQuery.isError && !commentsQuery.isLoading && (
            <div className="flex items-center gap-2 text-[13px] text-destructive" role="alert">
              <CircleAlert size={16} className="shrink-0" />
              Failed to load the MR comments.
              <Button size="xs" variant="outline" onClick={() => void commentsQuery.refetch()}>
                Retry
              </Button>
            </div>
          )}

          {coverage && comments.length === 0 && !commentIssue && !running && (
            <EmptyHint icon={MessageSquare}>
              No MR comments yet. Run an AI review, or wait for reviewers / the webhook.
            </EmptyHint>
          )}

          {threads.length > 0 && <ThreadList threads={threads} />}
        </TabsContent>
        <TabsContent value={REVIEW_TAB.USAGE} className="px-5 pt-4 pb-4">
          <UsageArtifact node={node} />
        </TabsContent>
      </ControlledTabs>
    </PanelShell>
  );
}
