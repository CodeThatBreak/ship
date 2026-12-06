"use client";

import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "./FormField";
import type { SelectFieldOption, SelectFieldProps } from "@/types/formFields";
import { getFormFieldControlProps } from "./utils/formFieldControlProps";

/** The default option renderer: the label with the hint beside it in gray. */
const defaultRenderOption = (option: SelectFieldOption): ReactNode => (
  <span>
    {option.label}
    {option.hint != null && (
      <>
        {" "}
        <span className="text-xs text-muted-foreground">{option.hint}</span>
      </>
    )}
  </span>
);

export function SelectField({
  value,
  options,
  onValueChange,
  placeholder,
  triggerClassName,
  contentClassName,
  renderOption = defaultRenderOption,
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
              {renderOption(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
