'use client';
import Link from 'next/link';
import { useCallback, useMemo } from 'react';
import { Inbox } from 'lucide-react';
import { NoDataScreen } from '@/components/shared/NoDataScreen';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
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
 * `initialFlows`. Data lives in `useFlowsViewQuery` (fetching rows);
 * state and actions live in `useFlowViewState` (active view,
 * both confirm-dialog mutations, the derived `dialog` state) — and every
 * consumer here (toolbar, row click, columns, overlay) only dispatches
 * through its single `onAction`.
 */
export function FlowsView({ initialFlows }: { initialFlows: FlowSummary[] }) {
  const { data, active, finished, listError, loading, refreshing, refreshAll } = useFlowsViewQuery(initialFlows);

  const {
    selectedViewId,

    dialog,
    deleteDisabled,
    finishDisabled,

    onAction,
  } = useFlowViewState({ refreshAll });

  // The table's chrome intents translate onto this screen's own `onAction`;
  // intents the flows screen does not use (search, filters, …) fall through.
  const onTableAction = useCallback(
    (action: TableScreenAction<FlowSummary>) => {
      switch (action.type) {
        case TABLE_SCREEN_ACTION.ROW_CLICKED:
          onAction({ type: FLOWS_VIEW_ACTION.OPEN, payload: { flow: action.payload.row } });
          return;
        case TABLE_SCREEN_ACTION.VIEW_CHANGED:
          onAction({ type: FLOWS_VIEW_ACTION.CHANGE_VIEW, payload: { viewId: action.payload.viewId } });
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          onAction({ type: FLOWS_VIEW_ACTION.REFRESH, payload: {} });
          return;
        default:
          return;
      }
    },
    [onAction]
  );

  const rows = useMemo(() => rowsForView(selectedViewId, active, finished), [selectedViewId, active, finished]);

  const error = useMemo(() => flowsTableError({ listError }), [listError]);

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
    () => flowColumns(onAction, { deleteDisabled, finishDisabled }),
    [onAction, deleteDisabled, finishDisabled]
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
          },
          showRefresh: true,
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
        rowClickable
        onAction={onTableAction}
      />

      <FlowsOverlay dialog={dialog} onAction={onAction} />
    </>
  );
}
