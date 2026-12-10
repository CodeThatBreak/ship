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
import { useFlowViewState } from './hooks/useFlowViewState';
import { useFlowsViewQuery } from './hooks/useFlowsViewQuery';
import { FLOW_VIEW } from '../../constants/flowViews';
import { EMPTY_MESSAGE_BY_VIEW } from './constants';
import { flowsTableError } from './utils/flowsTableError';
import { flowGroupOptions } from './utils/flowGroupOptions';
import { rowsForView } from './utils/rowsForView';

const flowRowId = (f: FlowSummary) => f.id;

/**
 * The flows list island (client): the rows arrive server-rendered as
 * `initialFlows`. Data lives in `useFlowsViewQuery` (fetching rows);
 * state and actions live in `useFlowViewState` (active view,
 * both confirm-dialog mutations, the derived `dialog` state) — and every
 * consumer here (table chrome, columns, overlay) only dispatches through
 * its single `onAction`, which also accepts the table intents.
 */
export function FlowsView({ initialFlows }: { initialFlows: FlowSummary[] }) {
  const { data, active, finished, listError, loading, refreshing, refreshAll } = useFlowsViewQuery(initialFlows);

  const {
    selectedViewId,
    groupByIds,
    showEmptyGroups,
    collapsedGroupIds,

    dialog,
    deleteDisabled,
    finishDisabled,

    onAction,
  } = useFlowViewState({ refreshAll });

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

  const grouping = useMemo(
    () => ({
      options: flowGroupOptions(data),
      selectedIds: groupByIds,
      collapsedIds: collapsedGroupIds,
      showEmptyGroups,
    }),
    [data, groupByIds, collapsedGroupIds, showEmptyGroups]
  );

  const toolbar = useMemo(
    () => ({
      viewSwitcher: {
        views,
        activeViewId: selectedViewId,
      },
      showRefresh: true,
      refreshing,
    }),
    [views, selectedViewId, refreshing]
  );

  return (
    <>
      <TableScreen<FlowSummary>
        title="Flows"
        description="Running and finished flows across your tasks."
        toolbar={toolbar}
        columns={columns}
        rows={rows}
        getRowId={flowRowId}
        grouping={grouping}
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
        onAction={onAction}
      />

      <FlowsOverlay dialog={dialog} onAction={onAction} />
    </>
  );
}
