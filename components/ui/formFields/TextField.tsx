'use client';

import { Input } from '@/components/ui/input';
import { FormField } from './FormField';
import type { TextFieldProps } from '@/types/formFields';
import { getFormFieldControlProps } from './utils/formFieldControlProps';

export function TextField({
  value,
  onChange,
  placeholder,
  inputClassName,
  autoComplete,
  ...fieldProps
}: TextFieldProps) {
  const controlProps = getFormFieldControlProps(fieldProps);

  return (
    <FormField {...fieldProps}>
      <Input
        {...controlProps}
        type="text"
        autoComplete={autoComplete}
        value={value}
        placeholder={placeholder}
        className={inputClassName}
        onChange={event => onChange(event.target.value)}
      />
    </FormField>
  );
}
