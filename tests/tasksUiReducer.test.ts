import { describe, expect, it } from 'vitest';
import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';
import { TASK_UI_ACTION } from '@/components/tasks/components/tasksView/constants/action';
import { INITIAL_TASKS_UI_STATE, tasksUiReducer } from '@/components/tasks/components/tasksView/reducer/tasksUiReducer';
import type { LiveTask } from '@/types/tasks';

describe('tasksUiReducer', () => {
  it('toggles a non-assignee filter on and off', () => {
    const added = tasksUiReducer(INITIAL_TASKS_UI_STATE, {
      type: TASK_UI_ACTION.FILTER_TOGGLED,
      payload: { key: TASK_FILTER.PROVIDER, value: 'jira' },
    });
    expect(added.filters[TASK_FILTER.PROVIDER]).toBe('jira');

    const removed = tasksUiReducer(added, {
      type: TASK_UI_ACTION.FILTER_TOGGLED,
      payload: { key: TASK_FILTER.PROVIDER, value: 'jira' },
    });
    expect(removed.filters[TASK_FILTER.PROVIDER]).toBeUndefined();
  });

  it('keeps the assignee single-choice and never empty', () => {
    const any = tasksUiReducer(INITIAL_TASKS_UI_STATE, {
      type: TASK_UI_ACTION.FILTER_TOGGLED,
      payload: { key: TASK_FILTER.ASSIGNEE, value: TASK_ASSIGNEE.ANY },
    });
    expect(any.filters[TASK_FILTER.ASSIGNEE]).toBe(TASK_ASSIGNEE.ANY);

    const stillAny = tasksUiReducer(any, {
      type: TASK_UI_ACTION.FILTER_TOGGLED,
      payload: { key: TASK_FILTER.ASSIGNEE, value: TASK_ASSIGNEE.ANY },
    });
    expect(stillAny.filters[TASK_FILTER.ASSIGNEE]).toBe(TASK_ASSIGNEE.ANY);
  });

  it('tracks the input immediately but the query text only when debounced', () => {
    const typed = tasksUiReducer(INITIAL_TASKS_UI_STATE, {
      type: TASK_UI_ACTION.TEXT_INPUT_CHANGED,
      payload: { value: 'bug' },
    });
    expect(typed.textInput).toBe('bug');
    expect(typed.text).toBe('');

    const settled = tasksUiReducer(typed, {
      type: TASK_UI_ACTION.TEXT_DEBOUNCED,
      payload: { value: 'bug' },
    });
    expect(settled.text).toBe('bug');
  });

  it('toggles parent collapse state', () => {
    const collapsed = tasksUiReducer(INITIAL_TASKS_UI_STATE, {
      type: TASK_UI_ACTION.PARENT_TOGGLED,
      payload: { key: 'PARENT-1' },
    });
    expect(collapsed.collapsedKeys.has('PARENT-1')).toBe(true);

    const expanded = tasksUiReducer(collapsed, {
      type: TASK_UI_ACTION.PARENT_TOGGLED,
      payload: { key: 'PARENT-1' },
    });
    expect(expanded.collapsedKeys.has('PARENT-1')).toBe(false);
  });

  it('opens and closes the build modal', () => {
    const target: LiveTask = {
      type: 'jira',
      id: 'DEMO-1',
      key: 'DEMO-1',
      summary: 'Demo',
      description: '',
      status: 'To Do',
      issueType: 'Task',
      priority: 'Medium',
      canonicalStatus: 'todo',
      canonicalPriority: 'medium',
      canonicalIssueType: 'task',
      externalUrl: '',
      parentKey: '',
      fields: {},
      raw: {},
    };
    const opened = tasksUiReducer(INITIAL_TASKS_UI_STATE, {
      type: TASK_UI_ACTION.BUILD_OPENED,
      payload: { task: target },
    });
    expect(opened.buildTarget).toBe(target);
    expect(tasksUiReducer(opened, { type: TASK_UI_ACTION.BUILD_CLOSED }).buildTarget).toBeNull();
  });

  it('clears filters and search back to the defaults', () => {
    const narrowed = tasksUiReducer(
      {
        ...INITIAL_TASKS_UI_STATE,
        filters: { [TASK_FILTER.ASSIGNEE]: TASK_ASSIGNEE.ANY, [TASK_FILTER.PROVIDER]: 'jira' },
        textInput: 'bug',
        text: 'bug',
      },
      { type: TASK_UI_ACTION.NARROWING_CLEARED }
    );
    expect(narrowed.filters).toEqual({ [TASK_FILTER.ASSIGNEE]: TASK_ASSIGNEE.ME });
    expect(narrowed.textInput).toBe('');
    expect(narrowed.text).toBe('');
  });
});
