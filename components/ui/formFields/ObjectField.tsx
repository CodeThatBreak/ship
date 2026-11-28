"use client";

import { Textarea } from "@/components/ui/textarea";
import { FormField } from "./FormField";
import type { JsonFieldProps } from "@/types/formFields";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

export function ObjectField({
  value,
  onChange,
  placeholder = "{ … }",
  rows = 3,
  inputClassName = "font-mono text-[12px]",
  ...fieldProps
}: JsonFieldProps) {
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
      />
    </FormField>
  );
}
