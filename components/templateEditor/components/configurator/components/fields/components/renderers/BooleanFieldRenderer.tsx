"use client";
/** The `boolean` renderer: one labelled on/off switch. */
import { SwitchField } from "@/components/ui/formFields/SwitchField";
import { effectiveConfigValue } from "../../../../../../configFieldLogic";
import type { ConfigFieldProps } from "../../types/configFieldProps";

export const BooleanFieldRenderer = ({
  field,
  value,
  defaultValue,
  onChange,
}: ConfigFieldProps) => (
  <SwitchField
    id={`config-${field.key}`}
    name={field.key}
    size="sm"
    label={field.label}
    description={field.help}
    value={effectiveConfigValue(value, defaultValue) === true}
    onChange={(nextValue) => onChange(nextValue)}
  />
);
