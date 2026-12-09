// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeleteTemplate } from '@/components/templates/components/templateGallery/hooks/useDeleteTemplate';
import { useTemplateGalleryState } from '@/components/templates/components/templateGallery/hooks/useTemplateGalleryState';
import { useTemplateGalleryQuery } from '@/components/templates/components/templateGallery/hooks/useTemplateGalleryQuery';
import { TEMPLATE_GALLERY_DIALOG_KIND } from '@/components/templates/components/templateGallery/constants';
import { TEMPLATE_GALLERY_ACTION } from '@/components/templates/components/templateGallery/constants/action';
import { templatesTableError } from '@/components/templates/components/templateGallery/utils/templatesTableError';
import { visibleTemplates } from '@/components/templates/components/templateGallery/utils/templateRows';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TemplateRow } from '@/types/templates';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
  apiFetchRaw: vi.fn(),
}));

const { apiGet, apiPost, apiDelete, apiFetchRaw } = await import('@/hooks/api/utils/apiClient');
const { HttpError } = await import('@/hooks/api/helpers/apiError');

const template = (overrides: Partial<TemplateRow> = {}): TemplateRow => ({
  id: 'tpl_1',
  name: 'Plan flow',
  description: 'Plans things',
  version: 1,
  isBuiltin: 0,
  trigger: { type: 'manual' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  nodeCount: 3,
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
  vi.mocked(apiFetchRaw).mockReset();
  push.mockClear();
  vi.mocked(apiGet).mockImplementation(async () => ({ templates: [template()] }));
});

describe('useTemplateGalleryQuery (data layer)', () => {
  it('exposes the fetched rows and refetch intents', async () => {
    const { result } = renderHook(() => useTemplateGalleryQuery(), { wrapper });

    await waitFor(() => expect(result.current.data.map(t => t.id)).toEqual(['tpl_1']));
    expect(result.current.listError).toBeNull();
    expect(result.current.loading).toBe(false);

    act(() => result.current.refreshAll());
    await waitFor(() => expect(vi.mocked(apiGet)).toHaveBeenCalledTimes(2));
  });

  it('surfaces a failed load as listError', async () => {
    vi.mocked(apiGet).mockRejectedValue(new HttpError('boom', { status: 500 }));
    const { result } = renderHook(() => useTemplateGalleryQuery(), { wrapper });

    await waitFor(() => expect(result.current.listError).toBe('boom'));
  });
});

/** The composition `TemplateGallery` uses: data hook feeding the state hook. */
function useTemplateGalleryForTest() {
  const query = useTemplateGalleryQuery();
  const state = useTemplateGalleryState({ refreshAll: query.refreshAll });
  const rows = visibleTemplates(query.data, state.search);
  return { query, ...state, rows };
}

describe('useTemplateGalleryState (state layer, over useTemplateGalleryQuery)', () => {
  it('pins starters first and filters by search through onAction', async () => {
    const builtin = template({ id: 'tpl_builtin', name: 'Starter', isBuiltin: 1, updatedAt: '2025-01-01T00:00:00.000Z' });
    const custom = template({ id: 'tpl_custom', name: 'Mine', updatedAt: '2026-06-01T00:00:00.000Z' });
    vi.mocked(apiGet).mockImplementation(async () => ({ templates: [custom, builtin] }));

    const { result } = renderHook(() => useTemplateGalleryForTest(), { wrapper });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.rows.map(t => t.id)).toEqual(['tpl_builtin', 'tpl_custom']);

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: 'mine' } }));
    expect(result.current.rows.map(t => t.id)).toEqual(['tpl_custom']);
  });

  it('routes open / dialog intents through the single onAction dispatch', async () => {
    vi.mocked(apiDelete).mockResolvedValue(undefined);
    const { result } = renderHook(() => useTemplateGalleryForTest(), { wrapper });
    await waitFor(() => expect(result.current.query.data).toHaveLength(1));
    const target = result.current.query.data[0];
    if (!target) throw new Error('fixture template missing');

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.OPEN, payload: { template: target } }));
    expect(push).toHaveBeenCalledWith('/templates/tpl_1');

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.REQUEST_DELETE, payload: { template: target } }));
    expect(result.current.dialog).toMatchObject({ kind: TEMPLATE_GALLERY_DIALOG_KIND.DELETE, template: target });

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.CONFIRM_DELETE, payload: { template: target } }));
    await waitFor(() => expect(result.current.dialog).toBeNull());
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/templates/tpl_1');

    act(() =>
      result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.REQUEST_WEBHOOK_PAYLOAD, payload: { template: target } })
    );
    expect(result.current.dialog).toMatchObject({ kind: TEMPLATE_GALLERY_DIALOG_KIND.PAYLOAD, template: target });

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG }));
    expect(result.current.dialog).toBeNull();
  });

  it('handles table chrome intents in the same onAction dispatch', async () => {
    const refreshAll = vi.fn();
    const { result } = renderHook(() => useTemplateGalleryState({ refreshAll }), { wrapper });
    const target = template();

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.ROW_CLICKED, payload: { row: target } }));
    expect(push).toHaveBeenCalledWith('/templates/tpl_1');

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} }));
    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.RETRY, payload: {} }));
    expect(refreshAll).toHaveBeenCalledTimes(2);

    act(() =>
      result.current.onAction({ type: TABLE_SCREEN_ACTION.HEADER_ACTION_CLICKED, payload: { actionId: 'template-nodes' } })
    );
    expect(push).toHaveBeenCalledWith('/templates/nodes');

    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED, payload: { actionId: 'import' } }));
    expect(result.current.dialog).toMatchObject({ kind: TEMPLATE_GALLERY_DIALOG_KIND.IMPORT });

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG }));
    expect(result.current.dialog).toBeNull();

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.IMPORTED, payload: { id: 'tpl_imported' } }));
    expect(push).toHaveBeenCalledWith('/templates/tpl_imported');

    vi.mocked(apiPost).mockResolvedValue({ id: 'tpl_new' });
    act(() => result.current.onAction({ type: TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED, payload: { actionId: 'create' } }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/templates/tpl_new'));
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith('/api/templates', {});
  });

  it('duplicates via export + import and opens the copy', async () => {
    vi.mocked(apiFetchRaw).mockResolvedValue({
      ok: true,
      text: async () => 'name: Plan flow',
    } as unknown as Response);
    vi.mocked(apiPost).mockResolvedValue({ id: 'tpl_copy' });
    const { result } = renderHook(() => useTemplateGalleryForTest(), { wrapper });
    await waitFor(() => expect(result.current.query.data).toHaveLength(1));
    const target = result.current.query.data[0];
    if (!target) throw new Error('fixture template missing');

    act(() => result.current.onAction({ type: TEMPLATE_GALLERY_ACTION.DUPLICATE, payload: { template: target } }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/templates/tpl_copy'));
    expect(vi.mocked(apiFetchRaw)).toHaveBeenCalledWith('/api/templates/tpl_1/export');
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith('/api/templates/import', { yaml: 'name: Plan flow', namePrefix: 'Copy' });
  });
});

describe('useDeleteTemplate', () => {
  it('deletes on confirm and clears the pending template on success', async () => {
    vi.mocked(apiDelete).mockResolvedValue(undefined);
    const { result } = renderHook(() => useDeleteTemplate(), { wrapper });
    const target = template();

    act(() => result.current.requestDelete(target));
    expect(result.current.pendingTemplate).toBe(target);

    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.pendingTemplate).toBeNull());
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/templates/tpl_1');
  });

  it('surfaces the server error in the dialog and close resets it', async () => {
    vi.mocked(apiDelete).mockRejectedValue(new HttpError('cannot delete', { status: 500 }));
    const { result } = renderHook(() => useDeleteTemplate(), { wrapper });
    const target = template();

    act(() => result.current.requestDelete(target));
    act(() => result.current.confirm(target));

    await waitFor(() => expect(result.current.errorMessage).toBe('cannot delete'));
    expect(result.current.pendingTemplate).toBe(target);

    act(() => result.current.close());
    expect(result.current.pendingTemplate).toBeNull();
    expect(result.current.errorMessage).toBeNull();
  });

  it('does not surface the previous template’s failure for a newly requested template', async () => {
    vi.mocked(apiDelete).mockRejectedValue(new HttpError('cannot delete', { status: 500 }));
    const { result } = renderHook(() => useDeleteTemplate(), { wrapper });
    const target = template();
    const other = template({ id: 'tpl_2' });

    act(() => result.current.requestDelete(target));
    act(() => result.current.confirm(target));
    await waitFor(() => expect(result.current.errorMessage).toBe('cannot delete'));

    act(() => result.current.requestDelete(other));
    expect(result.current.pendingTemplate).toBe(other);
    expect(result.current.errorMessage).toBeNull();
  });
});

describe('templatesTableError', () => {
  it('is undefined when nothing failed', () => {
    expect(templatesTableError({ listError: null, actionError: null })).toBeUndefined();
  });

  it('marks a list failure retryable and keeps stale-rows copy', () => {
    expect(templatesTableError({ listError: 'boom', actionError: null })).toEqual({
      title: 'Could not load templates',
      message: 'Failed to load templates: boom. Showing possibly stale rows.',
      retryable: true,
    });
  });

  it('marks an action failure non-retryable and joins both failures', () => {
    expect(templatesTableError({ listError: null, actionError: 'nope' })).toEqual({
      title: 'Action failed',
      message: 'nope',
      retryable: false,
    });
    expect(templatesTableError({ listError: 'boom', actionError: 'nope' })?.message).toContain('nope');
  });
});
