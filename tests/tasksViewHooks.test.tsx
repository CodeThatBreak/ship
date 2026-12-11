// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTasksViewQuery } from '@/components/tasks/components/tasksView/hooks/useTasksViewQuery';
import { useTasksViewState } from '@/components/tasks/components/tasksView/hooks/useTasksViewState';
import { TEXT_DEBOUNCE_MS } from '@/components/tasks/constants/tasks';
import { TASKS_EMPTY_ACTION, TASK_UI_ACTION } from '@/components/tasks/components/tasksView/constants/action';
import { TASK_GROUP_BY } from '@/components/tasks/components/tasksView/constants/groupBy';
import { tasksTableError } from '@/components/tasks/components/tasksView/utils/tasksTableError';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';
import type { LiveTask } from '@/types/tasks';

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPatch: vi.fn(),
}));

const { apiGet } = await import('@/hooks/api/utils/apiClient');

const task = (overrides: Partial<LiveTask> = {}): LiveTask =>
  ({
    type: 'jira',
    id: '1',
    key: 'DEV-1',
    summary: 'Fix feed',
    description: '',
    status: 'Open',
    issueType: 'Task',
    priority: 'Medium',
    canonicalStatus: 'todo',
    canonicalPriority: 'medium',
    canonicalIssueType: 'task',
    externalUrl: 'https://jira.example/DEV-1',
    parentKey: '',
    fields: {},
    raw: {},
    ...overrides,
  }) as LiveTask;

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
}

const lastGetUrl = () => String(vi.mocked(apiGet).mock.calls.at(-1)?.[0]);

beforeEach(() => {
  vi.mocked(apiGet).mockReset();
  vi.mocked(apiGet).mockImplementation(async () => ({ tasks: [task()], cached: false, ageSeconds: 0 }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useTasksViewQuery (data layer)', () => {
  it('exposes the feed rows and force-refresh intents', async () => {
    const { result } = renderHook(() => useTasksViewQuery({ [TASK_FILTER.ASSIGNEE]: TASK_ASSIGNEE.ME }, ''), { wrapper });

    await waitFor(() => expect(result.current.tasks.map(t => t.key)).toEqual(['DEV-1']));
    expect(result.current.loading).toBe(false);
    expect(result.current.staleError).toBeNull();

    act(() => result.current.forceRefresh());
    await waitFor(() => expect(lastGetUrl()).toContain('fresh=1'));
  });
});

describe('useTasksViewState (state layer, over useTasksViewQuery)', () => {
  it('routes table chrome intents onto the reducer state', async () => {
    const { result } = renderHook(() => useTasksViewState(), { wrapper });
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));
    expect(result.current.filters[TASK_FILTER.ASSIGNEE]).toBe(TASK_ASSIGNEE.ME);

    act(() =>
      result.current.onAction({
        type: TABLE_SCREEN_ACTION.FILTER_TOGGLED,
        payload: { groupId: TASK_FILTER.PROVIDER, optionId: 'jira' },
      })
    );
    expect(result.current.filters[TASK_FILTER.PROVIDER]).toBe('jira');
    await waitFor(() => expect(lastGetUrl()).toContain('kind=jira'));

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.FILTERS_CLEARED, payload: {} }));
    expect(result.current.filters[TASK_FILTER.PROVIDER]).toBeUndefined();
    expect(result.current.filters[TASK_FILTER.ASSIGNEE]).toBe(TASK_ASSIGNEE.ME);
  });

  it('debounces search text before it keys the feed query', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTasksViewState(), { wrapper });
    await act(async () => {
      await vi.waitFor(() => expect(result.current.tasks).toHaveLength(1));
    });

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: 'plan' } }));
    expect(result.current.textInput).toBe('plan');
    expect(result.current.text).toBe('');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEXT_DEBOUNCE_MS);
    });
    expect(result.current.text).toBe('plan');
    expect(lastGetUrl()).toContain('text=plan');
  });

  it('routes build-dialog and tree intents through the single onAction dispatch', async () => {
    const { result } = renderHook(() => useTasksViewState(), { wrapper });
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));
    const target = result.current.tasks[0];
    if (!target) throw new Error('fixture task missing');

    act(() => result.current.onAction({ type: TASK_UI_ACTION.BUILD_OPENED, payload: { task: target } }));
    expect(result.current.buildTarget).toBe(target);

    act(() => result.current.onAction({ type: TASK_UI_ACTION.BUILD_CLOSED }));
    expect(result.current.buildTarget).toBeNull();

    act(() => result.current.onAction({ type: TASK_UI_ACTION.PARENT_TOGGLED, payload: { key: 'DEV-1' } }));
    expect(result.current.collapsedKeys.has('DEV-1')).toBe(true);

    act(() => result.current.onAction({ type: TASK_UI_ACTION.NARROWING_CLEARED }));
    expect(result.current.text).toBe('');
    expect(result.current.textInput).toBe('');
  });

  it('routes group-by table intents onto the grouping state, dropping unknown levels', async () => {
    const { result } = renderHook(() => useTasksViewState(), { wrapper });
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));
    expect(result.current.groupByIds).toEqual([TASK_GROUP_BY.STATUS]);

    act(() =>
      result.current.onAction({
        type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
        payload: {
          groupIds: [TASK_GROUP_BY.STATUS, TASK_GROUP_BY.PRIORITY, TASK_GROUP_BY.ISSUE_TYPE, 'bogus'],
          showEmptyGroups: true,
        },
      })
    );
    expect(result.current.groupByIds).toEqual([
      TASK_GROUP_BY.STATUS,
      TASK_GROUP_BY.PRIORITY,
      TASK_GROUP_BY.ISSUE_TYPE,
    ]);
    expect(result.current.showEmptyGroups).toBe(true);

    act(() =>
      result.current.onAction({
        type: TABLE_SCREEN_ACTION.GROUP_TOGGLED,
        payload: { groupId: 'g1', collapsed: true },
      })
    );
    expect(result.current.collapsedGroupIds.has('g1')).toBe(true);

    act(() =>
      result.current.onAction({
        type: TABLE_SCREEN_ACTION.GROUP_TOGGLED,
        payload: { groupId: 'g1', collapsed: false },
      })
    );
    expect(result.current.collapsedGroupIds.has('g1')).toBe(false);
  });

  it('handles refresh/retry table intents via a forced refresh', async () => {
    const { result } = renderHook(() => useTasksViewState(), { wrapper });
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} }));
    await waitFor(() => expect(lastGetUrl()).toContain('fresh=1'));

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.RETRY, payload: {} }));
    await waitFor(() => expect(lastGetUrl()).toContain('fresh=1'));
  });

  it('routes no-data screen action ids through onAction', async () => {
    const { result } = renderHook(() => useTasksViewState(), { wrapper });
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: 'plan' } }));
    expect(result.current.textInput).toBe('plan');

    act(() => result.current.onAction(TASKS_EMPTY_ACTION.RESET));
    expect(result.current.textInput).toBe('');
    expect(result.current.text).toBe('');

    act(() => result.current.onAction(TASKS_EMPTY_ACTION.REFRESH));
    await waitFor(() => expect(lastGetUrl()).toContain('fresh=1'));
  });
});

describe('tasksTableError', () => {
  it('is undefined when the feed loaded', () => {
    expect(tasksTableError({ staleError: null, refreshError: null, queryError: null })).toBeUndefined();
  });

  it('prefers stale, then refresh, then query failures', () => {
    expect(tasksTableError({ staleError: 'stale', refreshError: 'refresh', queryError: 'query' })).toEqual({
      title: 'Stale tasks',
      message: 'stale',
      retryable: true,
    });
    expect(tasksTableError({ staleError: null, refreshError: 'refresh', queryError: 'query' })?.message).toBe('refresh');
    expect(tasksTableError({ staleError: null, refreshError: null, queryError: 'query' })).toEqual({
      title: 'Could not load tasks',
      message: 'query',
      retryable: true,
    });
  });
});
