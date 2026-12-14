'use client';

import { Input } from '@/components/ui/input';
import { FormField } from './FormField';
import type { PasswordFieldProps } from '@/types/formFields';
import { getFormFieldControlProps } from './utils/formFieldControlProps';

/**
 * Masked counterpart of TextField for write-only values: same shared
 * label/description/error layout, but the value is never shown in plain text.
 */
export const PasswordField = ({
  value,
  onChange,
  placeholder,
  inputClassName,
  autoComplete,
  ...fieldProps
}: PasswordFieldProps) => {
  const controlProps = getFormFieldControlProps(fieldProps);

  return (
    <FormField {...fieldProps}>
      <Input
        {...controlProps}
        type="password"
        autoComplete={autoComplete}
        value={value}
        placeholder={placeholder}
        className={inputClassName}
        onChange={event => onChange(event.target.value)}
      />
    </FormField>
  );
};
