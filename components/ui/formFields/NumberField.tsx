"use client";

import { Input } from "@/components/ui/input";
import { FormField } from "./FormField";
import type { NumberFieldProps } from "@/types/formFields";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

export function NumberField({
  value,
  onChange,
  placeholder,
  min,
  max,
  step,
  inputClassName,
  ...fieldProps
}: NumberFieldProps) {
  const controlProps = getFormFieldControlProps(fieldProps);

  return (
    <FormField {...fieldProps}>
      <Input
        {...controlProps}
        type="number"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step}
        className={inputClassName}
        onChange={(event) => onChange(event.target.value)}
      />
    </FormField>
  );
}
