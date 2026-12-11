// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fieldMappingsQueryOptions, useFieldMappings, usePutFieldMappings } from '@/components/settings/integrations/hooks/useFieldMappings';
import { queryKeys } from '@/constants/queryKeys';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
}));

const { apiGet, apiPatch } = await import('@/hooks/api/utils/apiClient');

const config: TaskFieldMappingConfig = {
  status: [{ pattern: 'qa', target: 'in_progress' }],
  priority: [],
  issueType: [],
};

let queryClient: QueryClient;

const wrapper = (children: ReactNode) => createElement(QueryClientProvider, { client: queryClient }, children);

const renderHookWithClient = <T,>(hook: () => T) => renderHook(hook, { wrapper: ({ children }) => wrapper(children) });

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(apiGet).mockReset().mockResolvedValue({ mappings: config });
  vi.mocked(apiPatch).mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  queryClient.clear();
});

describe('useFieldMappings (query)', () => {
  it('fetches the rules through the queryOptions factory and exposes them', async () => {
    const { result } = renderHookWithClient(() => useFieldMappings('jira', 'jri_1'));

    await waitFor(() => expect(result.current.mappings).toEqual(config));
    expect(apiGet).toHaveBeenCalledWith('/api/task-instances/jira/jri_1/field-mappings', expect.anything());
    expect(result.current.isError).toBe(false);
  });

  it('maps a load failure to an error message', async () => {
    vi.mocked(apiGet).mockRejectedValue(new Error('task instance not found: jri_1'));
    const { result } = renderHookWithClient(() => useFieldMappings('jira', 'jri_1'));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.errorMessage).toBe('task instance not found: jri_1');
  });

  it('exposes the queryOptions factory key/URL pair', () => {
    const options = fieldMappingsQueryOptions('jira', 'jri_1');
    expect(options.queryKey).toEqual(queryKeys.integrations.fieldMappings('jira', 'jri_1'));
  });
});

describe('usePutFieldMappings (mutation)', () => {
  it('PATCHes the instance endpoint with the fieldMappings body', async () => {
    const { result } = renderHookWithClient(() => usePutFieldMappings('jira', 'jri_1'));

    act(() => result.current.mutate(config));

    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith('/api/task-instances/jira/jri_1', { fieldMappings: config }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('invalidates the rules read and the instance list on settle', async () => {
    const mappingsKey = queryKeys.integrations.fieldMappings('jira', 'jri_1');
    const instancesKey = queryKeys.integrations.instances('task', 'jira');
    queryClient.setQueryData(mappingsKey, { mappings: null });
    queryClient.setQueryData(instancesKey, []);
    queryClient.setQueryData(queryKeys.tasks.liveScope, {});

    const { result } = renderHookWithClient(() => usePutFieldMappings('jira', 'jri_1'));
    act(() => result.current.mutate(config));

    await waitFor(() => expect(queryClient.getQueryState(mappingsKey)?.isInvalidated).toBe(true));
    await waitFor(() => expect(queryClient.getQueryState(instancesKey)?.isInvalidated).toBe(true));
    await waitFor(() => expect(queryClient.getQueryState(queryKeys.tasks.liveScope)?.isInvalidated).toBe(true));
  });

  it('surfaces the server error message on failure', async () => {
    vi.mocked(apiPatch).mockRejectedValue(new Error('task provider jira does not support field mappings'));
    const { result } = renderHookWithClient(() => usePutFieldMappings('jira', 'jri_1'));

    act(() => result.current.mutate(config));

    await waitFor(() => expect(result.current.error?.message).toBe('task provider jira does not support field mappings'));
  });
});