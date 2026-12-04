import type { ReactNode } from 'react';
import { cn } from 'cn';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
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
  orientation = 'vertical',
  children,
}: FormFieldBaseProps & {
  children: ReactNode;
  orientation?: 'vertical' | 'horizontal';
}) {
  const heading = (
    <>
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
    </>
  );

  return (
    <Field
      orientation={orientation}
      data-invalid={Boolean(error)}
      data-disabled={disabled || undefined}
      className={cn(orientation === 'horizontal' && 'flex-wrap', className)}
    >
      {orientation === 'horizontal' ? (
        <FieldContent className="min-w-0 flex-1">{heading}</FieldContent>
      ) : (
        heading
      )}
      {children}
      {error && (
        <FieldError
          id={`${id}-error`}
          className={cn(orientation === 'horizontal' && 'basis-full')}
        >
          {error}
        </FieldError>
      )}
    </Field>
  );
}
