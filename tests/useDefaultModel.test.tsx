// @vitest-environment jsdom

import '@/tests/setupDom';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDefaultModel } from '@/components/settings/general/hooks/useDefaultModel';
import type { Settings } from '@/types/settings';

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock('@/components/chat/hooks/useModels', () => ({
  useModels: () => ({ source: 'catalog', models: [], catalog: [], default: null, defaultChoice: null }),
}));

vi.mock('@/components/settings/general/hooks/usePatchSettings', () => ({
  usePatchSettings: () => ({ mutate, isPending: false }),
}));

const settingsWithModel = (defaultModel: string): Settings => ({
  defaultHarness: 'cursor',
  defaultExecutionMode: 'local',
  defaultModel,
  localAgent: { force: true, sandbox: false, timeoutMs: 1000 },
  status: {
    cursorApiKeySet: true,
    localAgentConfigured: true,
    gitHosts: {},
    taskProviders: {},
  },
});

beforeEach(() => mutate.mockClear());

describe('useDefaultModel', () => {
  it('parses the stored spec (model + params) into a choice', () => {
    const { result } = renderHook(() =>
      useDefaultModel(settingsWithModel('composer-2.5[fast=false,effort=high]'))
    );

    expect(result.current.choice).toEqual({
      id: 'composer-2.5',
      params: { fast: 'false', effort: 'high' },
    });
    expect(result.current.source).toBe('catalog');
  });

  it('no stored default parses to a null choice (account default)', () => {
    const { result } = renderHook(() => useDefaultModel(settingsWithModel('')));

    expect(result.current.choice).toBeNull();
  });

  it('saving a choice composes the wire spec so params reach the server', () => {
    const { result } = renderHook(() => useDefaultModel(settingsWithModel('')));

    act(() => {
      result.current.save({ id: 'gpt-x', params: { effort: 'low', fast: 'true' } });
    });

    expect(mutate).toHaveBeenCalledWith({ defaultModel: 'gpt-x[effort=low,fast=true]' }, undefined);
  });

  it('saving null clears the stored default', () => {
    const { result } = renderHook(() => useDefaultModel(settingsWithModel('gpt-x')));

    act(() => {
      result.current.save(null);
    });

    expect(mutate).toHaveBeenCalledWith({ defaultModel: '' }, undefined);
  });
});
