// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPatch: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  apiFetchRaw: vi.fn(),
}));

const { apiDelete, apiPatch, apiPost } = await import('@/hooks/api/utils/apiClient');
const { useMutation } = await import('@/hooks/api/useMutation');
const { HttpError } = await import('@/hooks/api/helpers/apiError');
const { errorCodeOf } = await import('@/hooks/api/helpers/apiHelpers');

type RepoVars = { id?: string; name: string };

const wrapperFor = (queryClient: QueryClient) => {
  function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children);
  }
  return Wrapper;
};

const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

beforeEach(() => {
  vi.mocked(apiPost).mockReset();
  vi.mocked(apiPatch).mockReset();
  vi.mocked(apiDelete).mockReset();
});

describe('useMutation', () => {
  it('derives method/url/body from variables (POST-or-PATCH save) and invalidates on settle', async () => {
    vi.mocked(apiPatch).mockResolvedValue(undefined);
    const queryClient = makeClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onSuccess = vi.fn();

    const { result } = renderHook(
      () =>
        useMutation<RepoVars, void>({
          method: vars => (vars.id ? 'PATCH' : 'POST'),
          url: vars => (vars.id ? `/api/repos/${vars.id}` : '/api/repos'),
          body: vars => ({ name: vars.name }),
          invalidates: () => [['repos'] as const],
          onSuccess,
        }),
      { wrapper: wrapperFor(queryClient) }
    );

    act(() => result.current.mutate({ id: 'r1', name: 'devflow' }));

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.isSuccess).toBe(true);
    expect(apiPatch).toHaveBeenCalledWith('/api/repos/r1', { name: 'devflow' });
    expect(apiPost).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['repos'] });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0]?.[0]).toBeUndefined();
    expect(onSuccess.mock.calls[0]?.[1]).toEqual({ id: 'r1', name: 'devflow' });
  });

  it('defaults to POST with variables as the body', async () => {
    vi.mocked(apiPost).mockResolvedValue({ ok: true });
    const queryClient = makeClient();

    const { result } = renderHook(
      () =>
        useMutation<{ action: string }, { ok: boolean }>({
          url: () => '/api/flows/flw_1/action',
          invalidates: () => [['flows', 'detail', 'flw_1'] as const],
        }),
      { wrapper: wrapperFor(queryClient) }
    );

    act(() => result.current.mutate({ action: 'finish' }));
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(apiPost).toHaveBeenCalledWith('/api/flows/flw_1/action', { action: 'finish' });
  });

  it('invalidates on error too, with data undefined, and surfaces HttpError.code', async () => {
    vi.mocked(apiPost).mockRejectedValue(new HttpError('taken', { status: 409, code: 'skipped_duplicate_trigger' }));
    const queryClient = makeClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const invalidates = vi.fn(() => [['flows', 'detail', 'flw_1'] as const]);
    const onError = vi.fn();

    const { result } = renderHook(
      () =>
        useMutation<{ action: string }, { ok: boolean }>({
          url: () => '/api/flows/flw_1/action',
          invalidates,
          onError,
        }),
      { wrapper: wrapperFor(queryClient) }
    );

    act(() => result.current.mutate({ action: 'run' }));
    await waitFor(() => expect(result.current.isPending).toBe(false));

    expect(result.current.isError).toBe(true);
    expect(errorCodeOf(result.current.error)).toBe('skipped_duplicate_trigger');
    expect(invalidates).toHaveBeenCalledWith({ action: 'run' }, undefined);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['flows', 'detail', 'flw_1'] });
    expect(onError).toHaveBeenCalled();
  });

  it('DELETE sends no body', async () => {
    vi.mocked(apiDelete).mockResolvedValue(undefined);
    const queryClient = makeClient();

    const { result } = renderHook(
      () =>
        useMutation<string, void>({
          method: 'DELETE',
          url: id => `/api/repos/${id}`,
          invalidates: () => [['repos'] as const],
        }),
      { wrapper: wrapperFor(queryClient) }
    );

    act(() => result.current.mutate('r1'));
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(apiDelete).toHaveBeenCalledWith('/api/repos/r1');
    expect(apiPost).not.toHaveBeenCalled();
    expect(apiPatch).not.toHaveBeenCalled();
  });
});
