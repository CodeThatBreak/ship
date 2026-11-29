"use client";

import { Textarea } from "@/components/ui/textarea";
import { FormField } from "./FormField";
import type { TextAreaFieldProps } from "@/types/formFields";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

export function TextAreaField({
  value,
  onChange,
  onBlur,
  placeholder,
  rows = 4,
  inputClassName,
  ...fieldProps
}: TextAreaFieldProps) {
  const controlProps = getFormFieldControlProps(fieldProps);

  return (
    <FormField {...fieldProps}>
      <Textarea
        {...controlProps}
        value={value}
        rows={rows}
        placeholder={placeholder}
        className={inputClassName}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onBlur?.(event.target.value)}
      />
    </FormField>
  );
}
