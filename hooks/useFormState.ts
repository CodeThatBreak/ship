'use client';

import { useCallback, useMemo, useRef, useState } from 'react';

export type FormValidationResult<Values, ValidationError> =
  { ok: true; values: Values } | { ok: false; error: ValidationError };

export type UseFormStateOptions<Values extends Record<string, unknown>, ValidationError> = {
  initialValues: Values;
  /** Changes reset values and errors once an in-flight submission finishes. */
  resetKey?: unknown;
  validate: (values: Values) => FormValidationResult<Values, ValidationError>;
  onSubmit: (values: Values) => Promise<unknown>;
  getErrorMessage?: (error: unknown) => string | null | undefined;
};

export type UseFormStateResult<Values extends Record<string, unknown>, ValidationError> = {
  values: Values;
  validation: FormValidationResult<Values, ValidationError>;
  validationError: ValidationError | null;
  submissionError: string | null;
  isSubmitting: boolean;
  setValue: (key: string, value: unknown) => void;
  validateForm: () => FormValidationResult<Values, ValidationError>;
  submit: () => Promise<void>;
  clearErrors: () => void;
};

const DEFAULT_ERROR_MESSAGE = 'The form could not be submitted. Try again.';

/** The shared submission-failure copy: the error's own message when it has one. */
export function formErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : DEFAULT_ERROR_MESSAGE;
}

/** Shared form state, validation, async submission, and error handling. */
export function useFormState<Values extends Record<string, unknown>, ValidationError>({
  initialValues,
  resetKey,
  validate,
  onSubmit,
  getErrorMessage = formErrorMessage,
}: UseFormStateOptions<Values, ValidationError>): UseFormStateResult<Values, ValidationError> {
  const [values, setValues] = useState(initialValues);
  const [activeResetKey, setActiveResetKey] = useState(resetKey);
  const [validationError, setValidationError] = useState<ValidationError | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const valuesRef = useRef(values);

  if (!isSubmitting && !Object.is(activeResetKey, resetKey)) {
    valuesRef.current = initialValues;
    setActiveResetKey(resetKey);
    setValues(initialValues);
    setValidationError(null);
    setSubmissionError(null);
  }

  const validation = useMemo(() => validate(values), [validate, values]);

  const clearErrors = useCallback(() => {
    setValidationError(null);
    setSubmissionError(null);
  }, []);

  const setValue = useCallback(
    (key: string, value: unknown) => {
      const nextValues = { ...valuesRef.current, [key]: value };
      valuesRef.current = nextValues;
      setValues(nextValues);
      clearErrors();
    },
    [clearErrors]
  );

  const validateForm = useCallback((): FormValidationResult<Values, ValidationError> => {
    const result = validate(valuesRef.current);
    setValidationError(result.ok ? null : result.error);
    setSubmissionError(null);
    return result;
  }, [validate]);

  const submit = useCallback(async (): Promise<void> => {
    if (submittingRef.current) return;
    const result = validateForm();
    if (!result.ok) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onSubmit(result.values);
    } catch (error) {
      setSubmissionError(getErrorMessage(error) ?? formErrorMessage(error));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [getErrorMessage, onSubmit, validateForm]);

  return {
    values,
    validation,
    validationError,
    submissionError,
    isSubmitting,
    setValue,
    validateForm,
    submit,
    clearErrors,
  };
}
