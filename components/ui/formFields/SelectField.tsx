"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "./FormField";
import type { SelectFieldProps } from "@/types/formFields";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

export function SelectField({
  value,
  options,
  onValueChange,
  placeholder,
  triggerClassName,
  contentClassName,
  ...fieldProps
}: SelectFieldProps) {
  const controlProps = getFormFieldControlProps(fieldProps);
  const items = options.map(({ value: optionValue, label }) => ({
    value: optionValue,
    label,
  }));

  return (
    <FormField {...fieldProps}>
      <Select
        id={fieldProps.id}
        name={fieldProps.name}
        value={value}
        items={items}
        disabled={fieldProps.disabled}
        required={fieldProps.required}
        onValueChange={(nextValue) => {
          if (nextValue !== null) {
            onValueChange(nextValue);
          }
        }}
      >
        <SelectTrigger {...controlProps} className={triggerClassName}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent align="start" className={contentClassName}>
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              <span>{option.label}</span>
              {option.hint != null && (
                <>
                  {" "}
                  <span className="text-xs text-muted-foreground">
                    {option.hint}
                  </span>
                </>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
