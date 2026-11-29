"use client";

import { Badge } from "@/components/ui/badge";
import { FormFieldRenderer } from "@/components/ui/formFields/FormFieldRenderer";
import type { StartContractField } from "@/modules/startContract/types";

/** The form row for one start contract field (the engine coerces/validates). */
export function StartFieldInput({
  field,
  value,
  onChange,
  error,
  disabled,
}: {
  field: StartContractField;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
  error?: string;
  disabled?: boolean;
}) {
  const label = field.label || field.key;

  return (
    <FormFieldRenderer
      fieldType={field.type}
      id={`start-${field.key}`}
      name={field.key}
      label={label}
      value={value}
      onChange={(nextValue) => onChange(field.key, nextValue)}
      required={field.required}
      error={error}
      disabled={disabled}
      labelSuffix={
        <>
          {field.label && (
            <code className="break-all font-mono text-[11px] text-muted-foreground">
              {field.key}
            </code>
          )}
          <Badge variant="outline" className="text-[10px]">
            {field.type}
          </Badge>
        </>
      }
    />
  );
}
