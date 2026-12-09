// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
}));

const { apiGet } = await import('@/hooks/api/utils/apiClient');
const { useQuery } = await import('@/hooks/api/useQuery');
const { apiQueryOptions } = await import('@/hooks/api/utils/apiQueryOptions');

const wrapperFor = (queryClient: QueryClient) => {
  function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children);
  }
  return Wrapper;
};

const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

beforeEach(() => {
  vi.mocked(apiGet).mockReset();
});

describe('useQuery (input form)', () => {
  it('fetches by colocated url + params and returns data', async () => {
    vi.mocked(apiGet).mockResolvedValue({ id: 'flw_1' });
    const { result } = renderHook(
      () =>
        useQuery<{ id: string }>({
          key: ['flows', 'detail', 'flw_1'] as const,
          url: '/api/flows/flw_1',
          params: { fresh: 1 },
        }),
      { wrapper: wrapperFor(makeClient()) }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ id: 'flw_1' });
    expect(apiGet).toHaveBeenCalledWith(
      '/api/flows/flw_1',
      expect.objectContaining({ params: { fresh: 1 }, signal: expect.any(AbortSignal) })
    );
  });

  it('applies select to the fetched payload', async () => {
    vi.mocked(apiGet).mockResolvedValue({ repos: [{ id: 'r1' }] });
    const { result } = renderHook(
      () =>
        useQuery<{ repos: { id: string }[] }, string[]>({
          key: ['repos'] as const,
          url: '/api/repos',
          select: data => data.repos.map(repo => repo.id),
        }),
      { wrapper: wrapperFor(makeClient()) }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(['r1']);
  });

  it('enabled: false does not fetch', async () => {
    vi.mocked(apiGet).mockResolvedValue({ id: 'x' });
    renderHook(
      () =>
        useQuery<{ id: string }>({
          key: ['flows', 'detail', ''] as const,
          url: '/api/flows/',
          enabled: false,
        }),
      { wrapper: wrapperFor(makeClient()) }
    );

    await waitFor(() => expect(apiGet).not.toHaveBeenCalled());
  });
});

describe('useQuery (prebuilt options form)', () => {
  it('accepts an apiQueryOptions factory object (SSR-sharing path)', async () => {
    vi.mocked(apiGet).mockResolvedValue([{ id: 'flw_1' }]);
    const { result } = renderHook(
      () => useQuery(apiQueryOptions<{ id: string }[]>({ key: ['flows', 'list'] as const, url: '/api/flows' })),
      { wrapper: wrapperFor(makeClient()) }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([{ id: 'flw_1' }]);
    expect(apiGet).toHaveBeenCalledWith('/api/flows', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });
});
