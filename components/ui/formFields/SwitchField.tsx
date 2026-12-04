"use client";

import { Switch } from "@/components/ui/switch";
import type { SwitchFieldProps } from "@/types/formFields";
import { FormField } from "./FormField";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

export function SwitchField({
  value,
  onChange,
  size = "default",
  ...fieldProps
}: SwitchFieldProps) {
  const controlProps = getFormFieldControlProps(fieldProps);

  return (
    <FormField {...fieldProps} orientation="horizontal">
      <Switch
        {...controlProps}
        size={size}
        checked={value}
        onCheckedChange={(checked) => onChange(checked === true)}
      />
    </FormField>
  );
}
