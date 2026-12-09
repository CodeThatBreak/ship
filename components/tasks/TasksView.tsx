'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { Inbox } from 'lucide-react';
import { NoDataScreen, NO_DATA_ACTION_VARIANT, type NoDataScreenAction } from '@/components/shared/NoDataScreen';
import { TableScreen, type TableScreenProps } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';
import type { ExecutionMode, LiveTask, RepoSummary, TaskProviderInfo, TemplateOption } from '@/types/tasks';
import { TEXT_DEBOUNCE_MS } from './constants/tasks';
import { TASKS_EMPTY_ACTION, TASK_UI_ACTION } from './constants/taskUiActions';
import { useLiveTasks } from './hooks/useLiveTasks';
import { INITIAL_TASKS_UI_STATE, tasksUiReducer } from './reducer/tasksUiReducer';
import { buildTaskColumns } from './components/TaskTableColumns';
import { buildTaskFilterGroups } from './utils/taskFilterGroups';
import { flattenTaskRows } from './utils/taskRows';
import type { TaskTableRow } from './types/taskRow';
import { BuildModal } from './buildModal/BuildModal';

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
 * The tasks island (client): the live feed rendered through the shared
 * `TableScreen` (header, filter toolbar, scrollable table) plus the build
 * modal. Screen state lives in one reducer fed by `onAction`; boot config
 * (providers, repos, templates, defaults) is passed down from the server page.
 */
export function TasksView({ providers, repos, defaultMode, templates, defaultTemplateId }: TasksViewProps) {
  const [state, onAction] = useReducer(tasksUiReducer, INITIAL_TASKS_UI_STATE);
  const { filters, textInput, text, buildTarget, collapsedKeys } = state;

  const { tasks, pending, refetching, refreshing, staleError, queryError, refreshError, forceRefresh } =
    useLiveTasks(filters, text);

  // debounced text filter: the input updates immediately, the query follows
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    []
  );
  const onSearchChange = useCallback(
    (value: string) => {
      onAction({ type: TASK_UI_ACTION.TEXT_INPUT_CHANGED, payload: { value } });
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        onAction({ type: TASK_UI_ACTION.TEXT_DEBOUNCED, payload: { value } });
      }, TEXT_DEBOUNCE_MS);
    },
    [onAction]
  );

  // The table's chrome intents translate onto the reducer dispatch; intents
  // the tasks screen does not use (view switcher, row click, …) fall through.
  const onTableAction = useCallback(
    (action: TableScreenAction<TaskTableRow>) => {
      switch (action.type) {
        case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
          onSearchChange(action.payload.value);
          return;
        case TABLE_SCREEN_ACTION.FILTER_TOGGLED:
          onAction({
            type: TASK_UI_ACTION.FILTER_TOGGLED,
            payload: { key: action.payload.groupId, value: action.payload.optionId },
          });
          return;
        case TABLE_SCREEN_ACTION.FILTERS_CLEARED:
          onAction({ type: TASK_UI_ACTION.FILTERS_CLEARED });
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          forceRefresh();
          return;
        default:
          return;
      }
    },
    [onAction, onSearchChange, forceRefresh]
  );

  const openBuild = useCallback(
    (task: LiveTask) => onAction({ type: TASK_UI_ACTION.BUILD_OPENED, payload: { task } }),
    [onAction]
  );
  const toggleParent = useCallback(
    (key: string) => onAction({ type: TASK_UI_ACTION.PARENT_TOGGLED, payload: { key } }),
    [onAction]
  );

  const columns = useMemo(
    () => buildTaskColumns({ onBuild: openBuild, onToggleParent: toggleParent, collapsedKeys }),
    [openBuild, toggleParent, collapsedKeys]
  );
  const rows = useMemo(() => flattenTaskRows(tasks, collapsedKeys), [tasks, collapsedKeys]);
  const filterGroups = useMemo(() => buildTaskFilterGroups({ providers, filters }), [providers, filters]);

  const feedError = staleError ?? refreshError ?? queryError ?? null;
  const error: TableScreenProps<TaskTableRow>['error'] = feedError
    ? { title: staleError ? 'Stale tasks' : 'Could not load tasks', message: feedError, retryable: true }
    : undefined;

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

  const onEmptyAction = (actionId: string) => {
    switch (actionId) {
      case TASKS_EMPTY_ACTION.REFRESH:
        forceRefresh();
        break;
      case TASKS_EMPTY_ACTION.RESET:
        onAction({ type: TASK_UI_ACTION.NARROWING_CLEARED });
        break;
    }
  };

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
          refreshing: refetching || refreshing,
        }}
        onAction={onTableAction}
        columns={columns}
        rows={rows}
        getRowId={getTaskRowId}
        loading={pending && tasks.length === 0}
        error={error}
        emptyMessage={feedError ? `Failed to load tasks: ${feedError}` : 'No tasks match the current filters.'}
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

      {buildTarget && (
        <BuildModal
          task={buildTarget}
          repos={repos}
          templates={templates}
          defaultMode={defaultMode}
          defaultTemplateId={defaultTemplateId}
          onClose={() => onAction({ type: TASK_UI_ACTION.BUILD_CLOSED })}
        />
      )}
    </>
  );
}
