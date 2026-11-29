import type { ReactNode } from 'react';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import type { FormFieldBaseProps } from '@/types/formFields';

/** Shared label, description, control, and inline-error layout for form fields. */
export function FormField({
  id,
  label,
  required,
  disabled,
  description,
  error,
  labelSuffix,
  className,
  children,
}: FormFieldBaseProps & { children: ReactNode }) {
  return (
    <Field data-invalid={Boolean(error)} data-disabled={disabled || undefined} className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <FieldLabel htmlFor={id} id={`${id}-label`} className="items-center gap-1.5">
          <span>{label}</span>
          {required && (
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          )}
        </FieldLabel>
        {labelSuffix}
      </div>
      {description && (
        <FieldDescription id={`${id}-description`} className="-mt-1">
          {description}
        </FieldDescription>
      )}
      {children}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
