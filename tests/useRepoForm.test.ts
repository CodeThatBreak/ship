// @vitest-environment jsdom

import '@/tests/setupDom';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Repo } from '@/components/settings/context';
import { useRepoForm } from '@/components/settings/repos/hooks/useRepoForm';

const baseRepo: Repo = {
  id: 'r1',
  name: 'api',
  cloudUrl: 'https://gitlab.com/g/api',
  localPath: '/Users/Shared/api',
  defaultBranch: 'main',
  useWorktrees: true,
  installCommand: 'npm ci',
  skipInstall: false,
  syncPaths: null,
  sharedDirs: null,
  setupCommand: null,
  worktreeTimeoutMs: null,
};

function renderRepoForm() {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onSaved = vi.fn();
  const { result } = renderHook(() => useRepoForm({ onSave, onSaved }));
  return { result, onSave, onSaved };
}

describe('useRepoForm (over useFormState)', () => {
  it('seeds values and touched policy from loadRepo with no dirty fields', () => {
    const { result } = renderRepoForm();

    act(() => result.current.loadRepo(baseRepo));

    expect(result.current.state.name).toBe('api');
    expect(result.current.state.installCommand).toBe('npm ci');
    expect(result.current.touchedPolicy.has('installCommand')).toBe(true);
    expect(result.current.touchedPolicy.has('syncPaths')).toBe(false);
    expect(result.current.dirtyFields.size).toBe(0);
    expect(result.current.canSubmit).toBe(true);
  });

  it('tracks touched policy fields and dirty fields through setField', () => {
    const { result } = renderRepoForm();
    act(() => result.current.loadRepo(baseRepo));

    act(() => result.current.setField('syncPaths', '.env*'));
    act(() => result.current.setField('name', 'api-renamed'));

    expect(result.current.touchedPolicy.has('syncPaths')).toBe(true);
    expect([...result.current.dirtyFields].sort()).toEqual(['name', 'syncPaths']);
  });

  it('reseeds touched policy when another repo is loaded', () => {
    const { result } = renderRepoForm();
    act(() => result.current.loadRepo(baseRepo));
    act(() => result.current.setField('syncPaths', '.env*'));
    expect(result.current.touchedPolicy.has('syncPaths')).toBe(true);

    act(() => result.current.loadRepo({ ...baseRepo, id: 'r2', installCommand: null }));

    expect(result.current.state.name).toBe('api');
    expect(result.current.touchedPolicy.has('syncPaths')).toBe(false);
    expect(result.current.touchedPolicy.has('installCommand')).toBe(false);
    expect(result.current.dirtyFields.size).toBe(0);
  });

  it('reset returns to the empty form and blocks submit while required fields are blank', () => {
    const { result } = renderRepoForm();
    act(() => result.current.loadRepo(baseRepo));

    act(() => result.current.reset());

    expect(result.current.state.name).toBe('');
    expect(result.current.canSubmit).toBe(false);
    expect(result.current.dirtyFields.size).toBe(0);
  });

  it('submits with values, touched policy, and editing id, then calls onSaved', async () => {
    const { result, onSave, onSaved } = renderRepoForm();
    act(() => result.current.loadRepo(baseRepo));
    act(() => result.current.setField('skipInstall', true));

    await act(async () => {
      await result.current.submit();
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    const [values, touchedPolicy, editingId] = onSave.mock.calls[0];
    expect(values.skipInstall).toBe(true);
    expect(touchedPolicy.has('skipInstall')).toBe(true);
    expect(touchedPolicy.has('installCommand')).toBe(true);
    expect(editingId).toBe('r1');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(result.current.submissionError).toBeNull();
  });

  it('surfaces a rejected save as submissionError without calling onSaved', async () => {
    const { result, onSave, onSaved } = renderRepoForm();
    onSave.mockRejectedValue(new Error('duplicate repo name'));
    act(() => result.current.loadRepo(baseRepo));

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.submissionError).toBe('duplicate repo name');
    expect(result.current.submitting).toBe(false);
    expect(onSaved).not.toHaveBeenCalled();
  });
});
