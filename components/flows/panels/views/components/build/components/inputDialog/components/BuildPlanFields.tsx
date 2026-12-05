"use client";

import { TextAreaField } from "@/components/ui/formFields/TextAreaField";
import { TextField } from "@/components/ui/formFields/TextField";
import {
  BUILD_INPUT_FIELDS,
} from "../../../constants/buildInputFields";
import type {
  BuildInputField,
  BuildInputFormState,
} from "../../../types/buildInputForm";

function fieldError(
  form: BuildInputFormState,
  field: string,
): string | undefined {
  return form.validationError?.field === field
    ? form.validationError.message
    : undefined;
}

function fieldValue(form: BuildInputFormState, field: BuildInputField): string {
  const value = form.values[field.key];
  return typeof value === "string" ? value : "";
}

/** The plan (required) and the optional named-branch fact field. */
export function BuildPlanFields({ form }: { form: BuildInputFormState }) {
  return (
    <>
      {BUILD_INPUT_FIELDS.map((field) => {
        const shared = {
          id: `build-input-${field.key}`,
          name: field.key,
          label: field.label,
          description: field.description,
          placeholder: field.placeholder,
          required: field.required,
          disabled: form.isSubmitting,
          error: fieldError(form, field.key),
        };
        if (field.type === "textarea") {
          return (
            <TextAreaField
              key={field.key}
              {...shared}
              value={fieldValue(form, field)}
              onChange={(value) => form.setValue(field.key, value)}
              rows={4}
            />
          );
        }
        return (
          <TextField
            key={field.key}
            {...shared}
            value={fieldValue(form, field)}
            onChange={(value) => form.setValue(field.key, value)}
            inputClassName="font-mono text-xs"
          />
        );
      })}
    </>
  );
}
