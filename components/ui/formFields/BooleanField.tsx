"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "./FormField";
import type { BooleanFieldProps } from "@/types/formFields";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

export function BooleanField({
  value,
  onChange,
  ...fieldProps
}: BooleanFieldProps) {
  const controlProps = getFormFieldControlProps(fieldProps);

  return (
    <FormField {...fieldProps}>
      <Checkbox
        {...controlProps}
        checked={value}
        onCheckedChange={(checked) => onChange(checked === true)}
      />
    </FormField>
  );
}
