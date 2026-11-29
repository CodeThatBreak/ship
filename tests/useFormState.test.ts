// @vitest-environment jsdom

import '@/tests/setupDom';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  useFormState,
  type FormValidationResult,
} from '@/hooks/useFormState';

type Values = { name: string };
type ValidationError = { fieldKey: string; message: string };

function validate(values: Values): FormValidationResult<Values, ValidationError> {
  const name = values.name.trim();
  if (!name) {
    return { ok: false, error: { fieldKey: 'name', message: 'Name is required' } };
  }
  return { ok: true, values: { name } };
}

describe('useFormState', () => {
  it('submits validated values and clears errors when a value changes', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useFormState<Values, ValidationError>({
        initialValues: { name: '' },
        validate,
        onSubmit,
      }),
    );

    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.validationError).toEqual({
      fieldKey: 'name',
      message: 'Name is required',
    });
    expect(onSubmit).not.toHaveBeenCalled();

    act(() => result.current.setValue('name', '  Apollo  '));
    expect(result.current.validationError).toBeNull();
    expect(result.current.submissionError).toBeNull();

    await act(async () => {
      await result.current.submit();
    });
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Apollo' });
    expect(result.current.isSubmitting).toBe(false);
  });

  it('captures submission errors and allows callers to clear them', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('Server rejected the form'));
    const { result } = renderHook(() =>
      useFormState<Values, ValidationError>({
        initialValues: { name: 'Apollo' },
        validate,
        onSubmit,
      }),
    );

    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.submissionError).toBe('Server rejected the form');
    expect(result.current.isSubmitting).toBe(false);

    act(() => result.current.clearErrors());
    expect(result.current.submissionError).toBeNull();
  });

  it('exposes current validation without requiring submission', () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useFormState<Values, ValidationError>({
        initialValues: { name: '' },
        validate,
        onSubmit,
      }),
    );

    expect(result.current.validation).toEqual({
      ok: false,
      error: { fieldKey: 'name', message: 'Name is required' },
    });
    expect(result.current.validationError).toBeNull();

    act(() => result.current.setValue('name', 'Apollo'));
    expect(result.current.validation).toEqual({ ok: true, values: { name: 'Apollo' } });
  });
});
