'use client';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Flag, Inbox, Trash2 } from 'lucide-react';
import { NoDataScreen } from '@/components/shared/NoDataScreen';
import { TableScreen, type TableScreenProps } from '@/components/shared/tableScreen/TableScreen';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import { queryKeys } from '@/constants/queryKeys';
import { apiFetch } from '@/hooks/localApiToken';
import { FLOW_ACTION, FLOW_STATUS } from '@/constants/flow';
import type { FlowSummary } from '@/types/flows';
import { EXECUTION_MODE_LOCAL } from '../constants/execution';
import { FLOW_VIEW, isFlowView, type FlowView } from '../constants/flowViews';
import { DeleteFlowDialog } from './DeleteFlowDialog';
import { FinishFlowDialog } from './FinishFlowDialog';
import { flowColumns } from './FlowColumns';
import { useFlowsQuery } from '../hooks/useFlowsQuery';
import { useWorktreeStatus } from '../hooks/useWorktreeStatus';

type FlowMutationErrorBody = { error?: string };

const flowRowId = (f: FlowSummary) => f.id;

/** Finished rows stay visible but dimmed, matching the old Finished section. */
const flowRowClassName = (f: FlowSummary) => (f.status === FLOW_STATUS.ACTIVE ? undefined : 'opacity-80');

/**
 * The flows list island (client): the rows arrive server-rendered as
 * `initialFlows`, refresh/delete/worktree polling stay live here through
 * TanStack Query. The screen itself is the shared `TableScreen`; the old
 * Running/Finished sections are its switchable views.
 */
export function FlowsView({ initialFlows }: { initialFlows: FlowSummary[] }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const flows = useFlowsQuery(initialFlows);
  const [pendingDelete, setPendingDelete] = useState<FlowSummary | null>(null);
  const [pendingFinish, setPendingFinish] = useState<FlowSummary | null>(null);
  const [view, setView] = useState<FlowView>(FLOW_VIEW.ALL);

  const data = flows.data ?? [];
  const active = data.filter(f => f.status === FLOW_STATUS.ACTIVE);
  const finished = data.filter(f => f.status !== FLOW_STATUS.ACTIVE);

  // Branch identity is persisted on the flow row. This slower scan only adds
  // live dirty/ahead/behind metrics and never controls branch visibility.
  const hasLocal = data.some(f => f.executionMode === EXECUTION_MODE_LOCAL);
  const worktrees = useWorktreeStatus(hasLocal);

  /** The delete confirm's destructive action: remove flow+children+worktree. */
  const removeFlow = useMutation({
    mutationFn: async (flow: FlowSummary) => {
      const res = await apiFetch(`/api/flows/${flow.id}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => ({}))) as FlowMutationErrorBody;
      if (!res.ok || body.error) {
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
    },
    onSuccess: () => {
      setPendingDelete(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.flows.list });
      void queryClient.invalidateQueries({ queryKey: queryKeys.flows.worktreeStatus });
    },
  });

  /** The finish confirm's action: POST the flow-level `finish` action. The
   *  route 409s when a node is still running (stop the run first) — the body's
   *  `error` message surfaces in the dialog. */
  const finishFlow = useMutation({
    mutationFn: async (flow: FlowSummary) => {
      const res = await apiFetch(`/api/flows/${flow.id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: FLOW_ACTION.FINISH }),
      });
      const body = (await res.json().catch(() => ({}))) as FlowMutationErrorBody;
      if (!res.ok || body.error) {
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
    },
    onSuccess: () => {
      setPendingFinish(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.flows.list });
    },
  });

  const openFlow = useCallback((f: FlowSummary) => router.push(`/flows/${f.id}`), [router]);

  // row actions — the actions cell renders the first action as an upfront
  // button and any further ones in a ⋯ menu (finish collapses there for active
  // rows, delete too — destructive)
  const getActions = useCallback(
    (f: FlowSummary): DataTableAction<FlowSummary>[] => [
      { label: 'Open', icon: <ArrowUpRight size={13} />, onSelect: () => openFlow(f) },
      // "Mark finished" is offered only for active flows — finished rows are
      // already terminal.
      ...(f.status === FLOW_STATUS.ACTIVE
        ? [
            {
              label: 'Mark finished',
              icon: <Flag size={13} />,
              title: 'Close the flow (done or failed) — its local worktree is removed',
              disabled: finishFlow.isPending,
              onSelect: () => setPendingFinish(f),
            },
          ]
        : []),
      {
        label: 'Delete',
        icon: <Trash2 size={13} />,
        title: 'Delete the whole flow (nodes, runs, comments and local worktree)',
        destructive: true,
        disabled: removeFlow.isPending,
        onSelect: () => setPendingDelete(f),
      },
    ],
    [openFlow, removeFlow.isPending, finishFlow.isPending]
  );

  const columns = useMemo(() => flowColumns(worktrees.data ?? {}, getActions), [worktrees.data, getActions]);

  const retryFlows = useCallback(() => {
    void flows.refetch();
  }, [flows]);

  const retryWorktrees = useCallback(() => {
    void worktrees.refetch();
  }, [worktrees]);

  const refreshAll = useCallback(() => {
    void flows.refetch();
    if (!hasLocal) return;
    void worktrees.refetch();
  }, [flows, hasLocal, worktrees]);

  const listError = flows.error?.message ?? null;
  const worktreeError = worktrees.error?.message ?? null;
  const error: TableScreenProps<FlowSummary>['error'] = listError
    ? { title: 'Could not load flows', message: listError, onRetry: retryFlows }
    : worktreeError
      ? { title: 'Worktree details unavailable', message: worktreeError, onRetry: retryWorktrees }
      : undefined;

  const views = useMemo(
    () => [
      { id: FLOW_VIEW.ALL, label: `All (${data.length})` },
      { id: FLOW_VIEW.RUNNING, label: `Running (${active.length})` },
      { id: FLOW_VIEW.FINISHED, label: `Finished (${finished.length})` },
    ],
    [data.length, active.length, finished.length]
  );

  const onViewChange = useCallback((viewId: string) => {
    if (isFlowView(viewId)) setView(viewId);
  }, []);

  const rows =
    view === FLOW_VIEW.RUNNING ? active : view === FLOW_VIEW.FINISHED ? finished : [...active, ...finished];

  const emptyMessage =
    view === FLOW_VIEW.RUNNING
      ? 'Nothing running. Agents show up here when a flow starts.'
      : view === FLOW_VIEW.FINISHED
        ? 'Nothing finished yet.'
        : 'No flows.';

  const deleteError = pendingDelete && removeFlow.error ? removeFlow.error.message : null;
  const finishError = pendingFinish && finishFlow.error ? finishFlow.error.message : null;

  const closeDeleteDialog = useCallback(() => {
    removeFlow.reset();
    setPendingDelete(null);
  }, [removeFlow]);

  const closeFinishDialog = useCallback(() => {
    finishFlow.reset();
    setPendingFinish(null);
  }, [finishFlow]);

  return (
    <>
      <TableScreen<FlowSummary>
        title="Flows"
        description="Running and finished flows across your tasks."
        toolbar={{
          viewSwitcher: { views, activeViewId: view, onChange: onViewChange },
          onRefresh: refreshAll,
          refreshing: flows.isFetching || (hasLocal && worktrees.isFetching),
        }}
        columns={columns}
        rows={rows}
        getRowId={flowRowId}
        loading={flows.isPending}
        error={error}
        emptyMessage={emptyMessage}
        emptyState={
          data.length === 0 ? (
            <NoDataScreen
              icon={Inbox}
              label="No flows yet"
              description={
                <>
                  Kick one off from a task on the{' '}
                  <Link href="/" className="underline">
                    Tasks
                  </Link>{' '}
                  page.
                </>
              }
            />
          ) : undefined
        }
        rowClassName={flowRowClassName}
        onRowClick={openFlow}
      />

      <DeleteFlowDialog
        flow={pendingDelete}
        busy={removeFlow.isPending && removeFlow.variables?.id === pendingDelete?.id}
        errorMessage={deleteError}
        onConfirm={f => removeFlow.mutate(f)}
        onClose={closeDeleteDialog}
      />

      <FinishFlowDialog
        flow={pendingFinish}
        busy={finishFlow.isPending && finishFlow.variables?.id === pendingFinish?.id}
        errorMessage={finishError}
        onConfirm={f => finishFlow.mutate(f)}
        onClose={closeFinishDialog}
      />
    </>
  );
}
