'use client';
import { useCallback, useMemo } from 'react';
import { Inbox } from 'lucide-react';
import { NoDataScreen, NO_DATA_ACTION_VARIANT, type NoDataScreenAction } from '@/components/shared/NoDataScreen';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';
import type { ExecutionMode, RepoSummary, TaskProviderInfo, TemplateOption } from '@/types/tasks';
import { TASKS_VIEW_EMPTY_MESSAGE } from './constants';
import { TASKS_EMPTY_ACTION, TASK_UI_ACTION } from './constants/action';
import { TasksOverlay } from './components/TasksOverlay';
import { useTasksViewState } from './hooks/useTasksViewState';
import { taskColumns } from './utils/taskColumns';
import { buildTaskFilterGroups } from './utils/taskFilterGroups';
import { flattenTaskRows } from './utils/taskRows';
import { tasksTableError } from './utils/tasksTableError';
import type { TaskTableRow } from './types';

export type TasksViewProps = {
  /** registered task providers (server-read) — the Provider filter chips */
  providers: TaskProviderInfo[];
  /** registered repos (server-read) — BuildModal picker */
  repos: RepoSummary[];
  /** settings default for the execution mode select */
  defaultMode: ExecutionMode;
  /** flow templates (server-read) — BuildModal picker */
  templates: TemplateOption[];
  /** settings default template (the SDLC loop) */
  defaultTemplateId: string;
};

const getTaskRowId = (row: TaskTableRow) => row.task.key;

/**
 * The tasks list island (client): the live feed rendered through the shared
 * `TableScreen` (header, filter toolbar, scrollable table) plus the build
 * modal. State and actions live in `useTasksViewState` (reducer state,
 * debounced search, the feed query composed over it, the build dialog) —
 * and every consumer here (table chrome, columns, overlay) only dispatches
 * through its single `onAction`, which also accepts the table intents.
 * Boot config (providers, repos, templates, defaults) is passed down from
 * the server page.
 */
export function TasksView({ providers, repos, defaultMode, templates, defaultTemplateId }: TasksViewProps) {
  const {
    tasks,
    loading,
    refreshing,
    staleError,
    queryError,
    refreshError,
    filters,
    textInput,
    text,
    buildTarget,
    collapsedKeys,
    onAction,
  } = useTasksViewState();

  const columns = useMemo(() => taskColumns(onAction, collapsedKeys), [onAction, collapsedKeys]);
  const rows = useMemo(() => flattenTaskRows(tasks, collapsedKeys), [tasks, collapsedKeys]);
  const filterGroups = useMemo(() => buildTaskFilterGroups({ providers, filters }), [providers, filters]);

  const feedError = staleError ?? refreshError ?? queryError;
  const error = useMemo(() => tasksTableError({ staleError, refreshError, queryError }), [staleError, refreshError, queryError]);

  const hasNarrowing =
    text.length > 0 ||
    filters[TASK_FILTER.ASSIGNEE] === TASK_ASSIGNEE.ANY ||
    Boolean(filters[TASK_FILTER.PROVIDER]) ||
    Boolean(filters[TASK_FILTER.STATUS_CATEGORY]);

  const emptyActions: readonly NoDataScreenAction[] = hasNarrowing
    ? [
        { id: TASKS_EMPTY_ACTION.REFRESH, label: 'Refresh', shortcut: ['R'] },
        { id: TASKS_EMPTY_ACTION.RESET, label: 'Clear filters', variant: NO_DATA_ACTION_VARIANT.SECONDARY },
      ]
    : [{ id: TASKS_EMPTY_ACTION.REFRESH, label: 'Refresh', shortcut: ['R'] }];

  const onEmptyAction = useCallback(
    (actionId: string) => {
      switch (actionId) {
        case TASKS_EMPTY_ACTION.REFRESH:
          onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} });
          break;
        case TASKS_EMPTY_ACTION.RESET:
          onAction({ type: TASK_UI_ACTION.NARROWING_CLEARED });
          break;
      }
    },
    [onAction]
  );

  return (
    <>
      <TableScreen<TaskTableRow>
        title="Tasks"
        description="Pick a task, choose a repo and template, and kick off a build."
        search={{ value: textInput, placeholder: 'Search tasks…' }}
        toolbar={{
          filterGroups,
          showClearFilters: true,
          showRefresh: true,
          refreshing,
        }}
        onAction={onAction}
        columns={columns}
        rows={rows}
        getRowId={getTaskRowId}
        loading={loading}
        error={error}
        emptyMessage={feedError ? `Failed to load tasks: ${feedError}` : TASKS_VIEW_EMPTY_MESSAGE}
        emptyState={
          <NoDataScreen
            icon={Inbox}
            label={text ? 'No matching tasks' : 'No tasks'}
            description={
              text
                ? `Nothing matches "${text}". Try clearing the search.`
                : 'No tasks match the current filters.'
            }
            actions={emptyActions}
            onAction={onEmptyAction}
          />
        }
      />

      <TasksOverlay
        buildTarget={buildTarget}
        repos={repos}
        templates={templates}
        defaultMode={defaultMode}
        defaultTemplateId={defaultTemplateId}
        onAction={onAction}
      />
    </>
  );
}
