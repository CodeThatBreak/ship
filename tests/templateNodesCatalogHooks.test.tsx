// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeleteNode } from '@/components/templates/components/templateNodesCatalog/hooks/useDeleteNode';
import { useTemplateNodesCatalogState } from '@/components/templates/components/templateNodesCatalog/hooks/useTemplateNodesCatalogState';
import { useTemplateNodesCatalogQuery } from '@/components/templates/components/templateNodesCatalog/hooks/useTemplateNodesCatalogQuery';
import { TEMPLATE_NODES_CATALOG_DIALOG_KIND } from '@/components/templates/components/templateNodesCatalog/constants';
import { TEMPLATE_NODES_CATALOG_ACTION } from '@/components/templates/components/templateNodesCatalog/constants/action';
import { nodesTableError } from '@/components/templates/components/templateNodesCatalog/utils/nodesTableError';
import { visibleNodes } from '@/components/templates/components/templateNodesCatalog/utils/nodeRows';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { NodeRow } from '@/types/templates';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
}));

const { apiGet, apiDelete } = await import('@/hooks/api/utils/apiClient');
const { HttpError } = await import('@/hooks/api/helpers/apiError');

const node = (overrides: Partial<NodeRow> = {}): NodeRow => ({
  id: 'node_1',
  key: 'plan',
  name: 'Plan',
  kind: 'agent',
  version: 1,
  description: 'Plans things',
  icon: null,
  isBuiltin: false,
  config: {},
  templateId: null,
  isLocal: false,
  updatedAt: '2026-01-02T00:00:00.000Z',
  ...overrides,
});

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
}

beforeEach(() => {
  vi.mocked(apiGet).mockReset();
  vi.mocked(apiDelete).mockReset();
  vi.mocked(apiGet).mockImplementation(async () => ({ nodeTemplates: [node()] }));
});

describe('useTemplateNodesCatalogQuery (data layer)', () => {
  it('exposes the fetched rows and refetch intents', async () => {
    const { result } = renderHook(() => useTemplateNodesCatalogQuery(), { wrapper });

    await waitFor(() => expect(result.current.data.map(n => n.id)).toEqual(['node_1']));
    expect(result.current.listError).toBeNull();
    expect(result.current.loading).toBe(false);

    act(() => result.current.refreshAll());
    await waitFor(() => expect(vi.mocked(apiGet)).toHaveBeenCalledTimes(2));
  });

  it('surfaces a failed load as listError', async () => {
    vi.mocked(apiGet).mockRejectedValue(new HttpError('boom', { status: 500 }));
    const { result } = renderHook(() => useTemplateNodesCatalogQuery(), { wrapper });

    await waitFor(() => expect(result.current.listError).toBe('boom'));
  });
});

/** The composition `TemplateNodesCatalog` uses: data hook feeding the state hook. */
function useTemplateNodesCatalogForTest() {
  const query = useTemplateNodesCatalogQuery();
  const state = useTemplateNodesCatalogState({ refreshAll: query.refreshAll });
  const rows = visibleNodes(query.data, state.search);
  return { query, ...state, rows };
}

describe('useTemplateNodesCatalogState (state layer, over useTemplateNodesCatalogQuery)', () => {
  it('pins built-ins first and filters by search through onAction', async () => {
    const builtin = node({ id: 'node_builtin', name: 'Build', isBuiltin: true, updatedAt: '2025-01-01T00:00:00.000Z' });
    const custom = node({ id: 'node_custom', name: 'Mine', updatedAt: '2026-06-01T00:00:00.000Z' });
    vi.mocked(apiGet).mockImplementation(async () => ({ nodeTemplates: [custom, builtin] }));

    const { result } = renderHook(() => useTemplateNodesCatalogForTest(), { wrapper });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.rows.map(n => n.id)).toEqual(['node_builtin', 'node_custom']);

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: 'mine' } }));
    expect(result.current.rows.map(n => n.id)).toEqual(['node_custom']);
  });

  it('routes configure / dialog intents through the single onAction dispatch', async () => {
    vi.mocked(apiDelete).mockResolvedValue(undefined);
    const { result } = renderHook(() => useTemplateNodesCatalogForTest(), { wrapper });
    await waitFor(() => expect(result.current.query.data).toHaveLength(1));
    const target = result.current.query.data[0];
    if (!target) throw new Error('fixture node missing');

    act(() => result.current.onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CONFIGURE, payload: { node: target } }));
    expect(result.current.dialog).toMatchObject({ kind: TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE, node: target });

    act(() => result.current.onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CLOSE_DIALOG }));
    expect(result.current.dialog).toBeNull();

    act(() => result.current.onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.REQUEST_DELETE, payload: { node: target } }));
    expect(result.current.dialog).toMatchObject({ kind: TEMPLATE_NODES_CATALOG_DIALOG_KIND.DELETE, node: target });

    act(() => result.current.onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CONFIRM_DELETE, payload: { node: target } }));
    await waitFor(() => expect(result.current.dialog).toBeNull());
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/node-templates/node_1');
  });

  it('handles table chrome intents in the same onAction dispatch', () => {
    const refreshAll = vi.fn();
    const { result } = renderHook(() => useTemplateNodesCatalogState({ refreshAll }), { wrapper });

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: 'x' } }));
    expect(result.current.search).toBe('x');

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} }));
    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.RETRY, payload: {} }));
    expect(refreshAll).toHaveBeenCalledTimes(2);

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED, payload: { actionId: 'new-node' } }));
    expect(result.current.dialog).toMatchObject({ kind: TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE, node: null });

    act(() => result.current.onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CLOSE_DIALOG }));
    expect(result.current.dialog).toBeNull();
  });
});

describe('useDeleteNode', () => {
  it('deletes on confirm and clears the pending node on success', async () => {
    vi.mocked(apiDelete).mockResolvedValue(undefined);
    const { result } = renderHook(() => useDeleteNode(), { wrapper });
    const target = node();

    act(() => result.current.requestDelete(target));
    expect(result.current.pendingRow).toBe(target);

    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.pendingRow).toBeNull());
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/node-templates/node_1');
  });

  it('surfaces the still-referenced refusal in the dialog and close resets it', async () => {
    vi.mocked(apiDelete).mockRejectedValue(new HttpError('node is still used by a template', { status: 409 }));
    const { result } = renderHook(() => useDeleteNode(), { wrapper });
    const target = node();

    act(() => result.current.requestDelete(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.errorMessage).toBe('node is still used by a template'));
    expect(result.current.pendingRow).toBe(target);

    act(() => result.current.close());
    expect(result.current.pendingRow).toBeNull();
    expect(result.current.errorMessage).toBeNull();
  });

  it('does not surface the previous node’s failure for a newly requested node', async () => {
    vi.mocked(apiDelete).mockRejectedValue(new HttpError('cannot delete', { status: 500 }));
    const { result } = renderHook(() => useDeleteNode(), { wrapper });
    const target = node();
    const other = node({ id: 'node_2' });

    act(() => result.current.requestDelete(target));
    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.errorMessage).toBe('cannot delete'));

    act(() => result.current.requestDelete(other));
    expect(result.current.pendingRow).toBe(other);
    expect(result.current.errorMessage).toBeNull();
  });
});

describe('nodesTableError', () => {
  it('is undefined when nothing failed', () => {
    expect(nodesTableError({ listError: null })).toBeUndefined();
  });

  it('marks a list failure retryable and keeps stale-rows copy', () => {
    expect(nodesTableError({ listError: 'boom' })).toEqual({
      title: 'Could not load template nodes',
      message: 'Failed to load template nodes: boom. Showing possibly stale rows.',
      retryable: true,
    });
  });
});
