'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { Inbox } from 'lucide-react';
import { NoDataScreen } from '@/components/shared/NoDataScreen';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { FLOW_STATUS } from '@/constants/flow';
import { cn } from '@/lib/utils';
import type { FlowSummary } from '@/types/flows';
import { flowColumns } from './utils/flowColumns';
import { FlowsOverlay } from './components/FlowsOverlay';
import { FLOWS_VIEW_ACTION } from './constants/action';
import { useFlowViewState } from './hooks/useFlowViewState';
import { useFlowsViewQuery } from './hooks/useFlowsViewQuery';
import { FLOW_VIEW } from '../../constants/flowViews';
import { EMPTY_MESSAGE_BY_VIEW } from './constants';
import { flowsTableError } from './utils/flowsTableError';
import { rowsForView } from './utils/rowsForView';

const flowRowId = (f: FlowSummary) => f.id;

/**
 * The flows list island (client): the rows arrive server-rendered as
 * `initialFlows`. Data lives in `useFlowsViewQuery` (fetching rows +
 * worktree scan); state and actions live in `useFlowViewState` (active view,
 * both confirm-dialog mutations, the derived `dialog` state) — and every
 * consumer here (toolbar, row click, columns, overlay) only dispatches
 * through its single `onAction`.
 */
export function FlowsView({ initialFlows }: { initialFlows: FlowSummary[] }) {
  const {
    data,
    active,
    finished,
    worktreeStatuses,
    listError,
    worktreeError,
    loading,
    refreshing,
    retryFlows,
    retryWorktrees,
    refreshAll,
  } = useFlowsViewQuery(initialFlows);

  const {
    selectedViewId,

    dialog,
    deleteDisabled,
    finishDisabled,

    onAction,
  } = useFlowViewState({ refreshAll });

  const rows = useMemo(() => rowsForView(selectedViewId, active, finished), [selectedViewId, active, finished]);

  const error = useMemo(
    () => flowsTableError({ listError, worktreeError, onRetryFlows: retryFlows, onRetryWorktrees: retryWorktrees }),
    [listError, worktreeError, retryFlows, retryWorktrees]
  );

  const emptyMessage = useMemo(() => EMPTY_MESSAGE_BY_VIEW[selectedViewId], [selectedViewId]);

  const views = useMemo(
    () => [
      { id: FLOW_VIEW.ALL, label: `All (${data.length})` },
      { id: FLOW_VIEW.RUNNING, label: `Running (${active.length})` },
      { id: FLOW_VIEW.FINISHED, label: `Finished (${finished.length})` },
    ],
    [data.length, active.length, finished.length]
  );

  const columns = useMemo(
    () => flowColumns(worktreeStatuses, onAction, { deleteDisabled, finishDisabled }),
    [worktreeStatuses, onAction, deleteDisabled, finishDisabled]
  );

  return (
    <>
      <TableScreen<FlowSummary>
        title="Flows"
        description="Running and finished flows across your tasks."
        toolbar={{
          viewSwitcher: {
            views,
            activeViewId: selectedViewId,
            onChange: viewId => onAction({ type: FLOWS_VIEW_ACTION.CHANGE_VIEW, payload: { viewId } }),
          },
          onRefresh: () => onAction({ type: FLOWS_VIEW_ACTION.REFRESH, payload: {} }),
          refreshing,
        }}
        columns={columns}
        rows={rows}
        getRowId={flowRowId}
        loading={loading}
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
        rowClassName={f => cn({ 'opacity-80': f.status !== FLOW_STATUS.ACTIVE })}
        onRowClick={flow => onAction({ type: FLOWS_VIEW_ACTION.OPEN, payload: { flow } })}
      />

      <FlowsOverlay dialog={dialog} onAction={onAction} />
    </>
  );
}
