import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
}));

const { apiGet } = await import('@/hooks/api/utils/apiClient');
const { apiQueryOptions } = await import('@/hooks/api/utils/apiQueryOptions');

beforeEach(() => {
  vi.mocked(apiGet).mockReset();
});

describe('apiQueryOptions', () => {
  it('passes the query key through verbatim and forwards url/params/signal', async () => {
    vi.mocked(apiGet).mockResolvedValue({ id: 'flw_1' });
    const key = ['flows', 'detail', 'flw_1'] as const;
    const opts = apiQueryOptions<{ id: string }>({
      key,
      url: '/api/flows/flw_1',
      params: { fresh: 1 },
    });
    expect(opts.queryKey).toBe(key);

    const queryFn = opts.queryFn;
    if (!queryFn) throw new Error('expected queryFn');
    const controller = new AbortController();
    await expect(queryFn({ signal: controller.signal } as never)).resolves.toEqual({ id: 'flw_1' });
    expect(apiGet).toHaveBeenCalledWith('/api/flows/flw_1', { params: { fresh: 1 }, signal: controller.signal });
  });

  it('passes staleTime/enabled/refetchInterval through and maps placeholderData', () => {
    const opts = apiQueryOptions<unknown[]>({
      key: ['flows', 'list'],
      url: '/api/flows',
      staleTime: Infinity,
      enabled: false,
      refetchInterval: 5000,
      placeholderData: 'keepPreviousData',
    });
    expect(opts.staleTime).toBe(Infinity);
    expect(opts.enabled).toBe(false);
    expect(opts.refetchInterval).toBe(5000);
    expect(typeof opts.placeholderData).toBe('function');
  });

  it('works with fetchQuery (SSR/preload parity)', async () => {
    vi.mocked(apiGet).mockResolvedValue([{ id: 'flw_1' }]);
    const queryClient = new QueryClient();
    const data = await queryClient.fetchQuery(
      apiQueryOptions<{ id: string }[]>({ key: ['flows', 'list'], url: '/api/flows' })
    );
    expect(data).toEqual([{ id: 'flw_1' }]);
    expect(apiGet).toHaveBeenCalledWith('/api/flows', { params: undefined, signal: expect.any(AbortSignal) });
  });

  it('select transforms the fetched data', async () => {
    vi.mocked(apiGet).mockResolvedValue({ repos: [{ id: 'r1' }], serverHome: '/home' });
    const opts = apiQueryOptions<{ repos: { id: string }[]; serverHome: string }, { id: string }[]>({
      key: ['repos'],
      url: '/api/repos',
      select: data => data.repos,
    });
    const select = opts.select;
    if (!select) throw new Error('expected select');
    expect(select({ repos: [{ id: 'r1' }], serverHome: '/home' })).toEqual([{ id: 'r1' }]);
  });
});
