// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeleteFlow } from '@/components/flows/components/flowView/hooks/useDeleteFlow';
import { useFinishFlow } from '@/components/flows/components/flowView/hooks/useFinishFlow';
import { useFlowViewState } from '@/components/flows/components/flowView/hooks/useFlowViewState';
import { useFlowsViewQuery } from '@/components/flows/components/flowView/hooks/useFlowsViewQuery';
import { FLOW_ACTION, FLOW_STATUS } from '@/constants/flow';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import { FLOW_VIEW } from '@/components/flows/constants/flowViews';
import { EMPTY_MESSAGE_BY_VIEW, FLOWS_DIALOG_KIND } from '@/components/flows/components/flowView/constants';
import { FLOWS_VIEW_ACTION } from '@/components/flows/components/flowView/constants/action';
import { rowsForView } from '@/components/flows/components/flowView/utils/rowsForView';
import type { FlowSummary } from '@/types/flows';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
}));

const { apiGet, apiPost, apiDelete } = await import('@/hooks/api/utils/apiClient');
const { HttpError } = await import('@/hooks/api/helpers/apiError');

const flow = (overrides: Partial<FlowSummary> = {}): FlowSummary => ({
  id: 'flw_1',
  taskId: 'tsk_1',
  name: 'DEV-1 flow',
  status: FLOW_STATUS.ACTIVE,
  taskKey: 'DEV-1',
  taskSummary: 'Do the thing',
  executionMode: 'local',
  ...overrides,
});

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
}

beforeEach(() => {
  vi.mocked(apiGet).mockReset();
  vi.mocked(apiPost).mockReset();
  vi.mocked(apiDelete).mockReset();
  push.mockClear();
  vi.mocked(apiGet).mockImplementation(async () => ({ flows: [] }));
});

describe('useFlowsViewQuery (data layer)', () => {
  it('partitions rows by status', () => {
    const activeFlow = flow({ id: 'f_active' });
    const doneFlow = flow({ id: 'f_done', status: FLOW_STATUS.DONE });

    const { result } = renderHook(() => useFlowsViewQuery([activeFlow, doneFlow]), { wrapper });

    expect(result.current.data.map(f => f.id)).toEqual(['f_active', 'f_done']);
    expect(result.current.active.map(f => f.id)).toEqual(['f_active']);
    expect(result.current.finished.map(f => f.id)).toEqual(['f_done']);
    expect(result.current.loading).toBe(false);
  });
});

/** The composition `FlowsView` uses: data hook feeding the state hook. */
function useFlowsViewForTest(initialFlows: FlowSummary[]) {
  const query = useFlowsViewQuery(initialFlows);
  const state = useFlowViewState({ refreshAll: query.refreshAll });
  const rows = rowsForView(state.selectedViewId, query.active, query.finished);
  const views = [
    { id: FLOW_VIEW.ALL, label: `All (${query.data.length})` },
    { id: FLOW_VIEW.RUNNING, label: `Running (${query.active.length})` },
    { id: FLOW_VIEW.FINISHED, label: `Finished (${query.finished.length})` },
  ];
  return {
    query,
    ...state,
    rows,
    views,
    emptyMessage: EMPTY_MESSAGE_BY_VIEW[state.selectedViewId],
  };
}

describe('useFlowViewState (state layer, over useFlowsViewQuery)', () => {
  it('partitions rows by view and labels the switcher with counts', () => {
    const activeFlow = flow({ id: 'f_active' });
    const doneFlow = flow({ id: 'f_done', status: FLOW_STATUS.DONE });

    const { result } = renderHook(() => useFlowsViewForTest([activeFlow, doneFlow]), { wrapper });

    expect(result.current.rows.map(f => f.id)).toEqual(['f_active', 'f_done']);
    expect(result.current.views.map(v => v.label)).toEqual(['All (2)', 'Running (1)', 'Finished (1)']);
    expect(result.current.emptyMessage).toBe('No flows.');

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.VIEW_CHANGED, payload: { viewId: FLOW_VIEW.RUNNING } }));
    expect(result.current.rows.map(f => f.id)).toEqual(['f_active']);
    expect(result.current.emptyMessage).toContain('Nothing running');

    act(() =>
      result.current.onAction({ type: TABLE_SCREEN_ACTION.VIEW_CHANGED, payload: { viewId: FLOW_VIEW.FINISHED } })
    );
    expect(result.current.rows.map(f => f.id)).toEqual(['f_done']);
    expect(result.current.emptyMessage).toBe('Nothing finished yet.');

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.VIEW_CHANGED, payload: { viewId: 'bogus' } }));
    expect(result.current.selectedViewId).toBe(FLOW_VIEW.FINISHED);
  });

  it('routes open / dialog intents through the single onAction dispatch', async () => {
    vi.mocked(apiPost).mockResolvedValue({});
    const { result } = renderHook(() => useFlowsViewForTest([flow()]), { wrapper });
    const target = result.current.query.data[0];
    if (!target) throw new Error('fixture flow missing');

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.OPEN, payload: { flow: target } }));
    expect(push).toHaveBeenCalledWith('/flows/flw_1');

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.REQUEST_DELETE, payload: { flow: target } }));
    expect(result.current.dialog).toMatchObject({ kind: FLOWS_DIALOG_KIND.DELETE, flow: target });

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CLOSE_DIALOG }));
    expect(result.current.dialog).toBeNull();

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.REQUEST_FINISH, payload: { flow: target } }));
    expect(result.current.dialog).toMatchObject({ kind: FLOWS_DIALOG_KIND.FINISH, flow: target });

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CONFIRM_FINISH, payload: { flow: target } }));
    await waitFor(() => expect(result.current.dialog).toBeNull());
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith('/api/flows/flw_1/action', {
      action: FLOW_ACTION.FINISH,
    });
  });

  it('handles table chrome intents in the same onAction dispatch', () => {
    const refreshAll = vi.fn();
    const { result } = renderHook(() => useFlowViewState({ refreshAll }), { wrapper });
    const target = flow();

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.VIEW_CHANGED, payload: { viewId: FLOW_VIEW.RUNNING } }));
    expect(result.current.selectedViewId).toBe(FLOW_VIEW.RUNNING);

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.ROW_CLICKED, payload: { row: target } }));
    expect(push).toHaveBeenCalledWith('/flows/flw_1');

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} }));
    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.RETRY, payload: {} }));
    expect(refreshAll).toHaveBeenCalledTimes(2);

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: 'x' } }));
    expect(result.current.selectedViewId).toBe(FLOW_VIEW.RUNNING);
    expect(refreshAll).toHaveBeenCalledTimes(2);
  });
});

describe('useDeleteFlow', () => {
  it('deletes on confirm and clears the pending flow on success', async () => {
    vi.mocked(apiDelete).mockResolvedValue(undefined);
    const { result } = renderHook(() => useDeleteFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestDelete(target));
    expect(result.current.pendingFlow).toBe(target);

    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.pendingFlow).toBeNull());
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/flows/flw_1');
  });

  it('surfaces the server error in the dialog and close resets it', async () => {
    vi.mocked(apiDelete).mockRejectedValue(new HttpError('cannot delete', { status: 500 }));
    const { result } = renderHook(() => useDeleteFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestDelete(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.errorMessage).toBe('cannot delete'));
    expect(result.current.pendingFlow).toBe(target);

    act(() => result.current.close());
    expect(result.current.pendingFlow).toBeNull();
    expect(result.current.errorMessage).toBeNull();
  });

  it('does not surface the previous flow’s failure for a newly requested flow', async () => {
    vi.mocked(apiDelete).mockRejectedValue(new HttpError('cannot delete', { status: 500 }));
    const { result } = renderHook(() => useDeleteFlow(), { wrapper });
    const target = flow();
    const other = flow({ id: 'flw_2' });

    act(() => result.current.requestDelete(target));
    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.errorMessage).toBe('cannot delete'));

    act(() => result.current.requestDelete(other));
    expect(result.current.pendingFlow).toBe(other);
    expect(result.current.errorMessage).toBeNull();
  });
});

describe('useFinishFlow', () => {
  it('posts the finish action and clears the pending flow on success', async () => {
    vi.mocked(apiPost).mockResolvedValue({});
    const { result } = renderHook(() => useFinishFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestFinish(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.pendingFlow).toBeNull());
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith('/api/flows/flw_1/action', {
      action: FLOW_ACTION.FINISH,
    });
  });

  it('surfaces the 409 message (a node is still running) in the dialog', async () => {
    vi.mocked(apiPost).mockRejectedValue(new HttpError('a node is still running', { status: 409 }));
    const { result } = renderHook(() => useFinishFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestFinish(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.errorMessage).toBe('a node is still running'));
    expect(result.current.pendingFlow).toBe(target);
  });
});
