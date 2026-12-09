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
import { FLOW_VIEW } from '@/components/flows/constants/flowViews';
import { EMPTY_MESSAGE_BY_VIEW, FLOWS_DIALOG_KIND } from '@/components/flows/components/flowView/constants';
import { FLOWS_VIEW_ACTION } from '@/components/flows/components/flowView/constants/action';
import { rowsForView } from '@/components/flows/components/flowView/utils/rowsForView';
import type { FlowSummary } from '@/types/flows';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

vi.mock('@/hooks/localApiToken', () => ({
  apiFetch: vi.fn(),
}));

vi.mock('@/hooks/fetchJson', () => ({
  fetchJson: vi.fn(),
}));

const { apiFetch } = await import('@/hooks/localApiToken');
const { fetchJson } = await import('@/hooks/fetchJson');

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

const okResponse = () => ({ ok: true, status: 200, json: async () => ({}) }) as Response;
const failResponse = (status: number, error: string) =>
  ({ ok: false, status, json: async () => ({ error }) }) as Response;

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
}

beforeEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(fetchJson).mockReset();
  push.mockClear();
  vi.mocked(fetchJson).mockImplementation(async (url: string) =>
    url.includes('worktree-status') ? { statuses: {} } : { flows: [] }
  );
});

describe('useFlowsViewQuery (data layer)', () => {
  it('partitions rows by status and exposes the worktree scan', () => {
    const activeFlow = flow({ id: 'f_active' });
    const doneFlow = flow({ id: 'f_done', status: FLOW_STATUS.DONE });

    const { result } = renderHook(() => useFlowsViewQuery([activeFlow, doneFlow]), { wrapper });

    expect(result.current.data.map(f => f.id)).toEqual(['f_active', 'f_done']);
    expect(result.current.active.map(f => f.id)).toEqual(['f_active']);
    expect(result.current.finished.map(f => f.id)).toEqual(['f_done']);
    expect(result.current.worktreeStatuses).toEqual({});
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

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CHANGE_VIEW, payload: { viewId: FLOW_VIEW.RUNNING } }));
    expect(result.current.rows.map(f => f.id)).toEqual(['f_active']);
    expect(result.current.emptyMessage).toContain('Nothing running');

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CHANGE_VIEW, payload: { viewId: FLOW_VIEW.FINISHED } }));
    expect(result.current.rows.map(f => f.id)).toEqual(['f_done']);
    expect(result.current.emptyMessage).toBe('Nothing finished yet.');

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CHANGE_VIEW, payload: { viewId: 'bogus' } }));
    expect(result.current.selectedViewId).toBe(FLOW_VIEW.FINISHED);
  });

  it('routes open / dialog intents through the single onAction dispatch', async () => {
    vi.mocked(apiFetch).mockResolvedValue(okResponse());
    const { result } = renderHook(() => useFlowsViewForTest([flow()]), { wrapper });
    const target = result.current.query.data[0];
    if (!target) throw new Error('fixture flow missing');

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.OPEN, payload: { flow: target } }));
    expect(push).toHaveBeenCalledWith('/flows/flw_1');

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.REQUEST_DELETE, payload: { flow: target } }));
    expect(result.current.dialog).toMatchObject({ kind: FLOWS_DIALOG_KIND.DELETE, flow: target });

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CLOSE_DIALOG, payload: {} }));
    expect(result.current.dialog).toBeNull();

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.REQUEST_FINISH, payload: { flow: target } }));
    expect(result.current.dialog).toMatchObject({ kind: FLOWS_DIALOG_KIND.FINISH, flow: target });

    act(() => result.current.onAction({ type: FLOWS_VIEW_ACTION.CONFIRM_FINISH, payload: { flow: target } }));
    await waitFor(() => expect(result.current.dialog).toBeNull());
    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/flows/flw_1/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: FLOW_ACTION.FINISH }),
    });
  });
});

describe('useDeleteFlow', () => {
  it('deletes on confirm and clears the pending flow on success', async () => {
    vi.mocked(apiFetch).mockResolvedValue(okResponse());
    const { result } = renderHook(() => useDeleteFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestDelete(target));
    expect(result.current.pendingFlow).toBe(target);

    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.pendingFlow).toBeNull());
    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/flows/flw_1', { method: 'DELETE' });
  });

  it('surfaces the server error in the dialog and close resets it', async () => {
    vi.mocked(apiFetch).mockResolvedValue(failResponse(500, 'cannot delete'));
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
});

describe('useFinishFlow', () => {
  it('posts the finish action and clears the pending flow on success', async () => {
    vi.mocked(apiFetch).mockResolvedValue(okResponse());
    const { result } = renderHook(() => useFinishFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestFinish(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.pendingFlow).toBeNull());
    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/flows/flw_1/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: FLOW_ACTION.FINISH }),
    });
  });

  it('surfaces the 409 message (a node is still running) in the dialog', async () => {
    vi.mocked(apiFetch).mockResolvedValue(failResponse(409, 'a node is still running'));
    const { result } = renderHook(() => useFinishFlow(), { wrapper });
    const target = flow();

    act(() => result.current.requestFinish(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.errorMessage).toBe('a node is still running'));
    expect(result.current.pendingFlow).toBe(target);
  });
});

