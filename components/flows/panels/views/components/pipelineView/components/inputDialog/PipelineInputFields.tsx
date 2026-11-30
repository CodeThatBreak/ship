"use client";

import { NumberField } from "@/components/ui/formFields/NumberField";
import { TextAreaField } from "@/components/ui/formFields/TextAreaField";
import { TextField } from "@/components/ui/formFields/TextField";
import { PIPELINE_INPUT_FIELDS } from "../../constants/pipelineInputFields";
import type {
  PipelineInputField,
  PipelineInputFormState,
} from "../../types/pipelineInput";

function fieldError(
  form: PipelineInputFormState,
  field: string,
): string | undefined {
  return form.validationError?.field === field
    ? form.validationError.message
    : undefined;
}

function fieldValue(form: PipelineInputFormState, field: PipelineInputField): string {
  const value = form.values[field.key];
  return typeof value === "string" ? value : "";
}

export function PipelineInputFields({ form }: { form: PipelineInputFormState }) {
  const fields = PIPELINE_INPUT_FIELDS.filter(
    (field) => field.key !== "guidance" || form.showFixGuidance,
  );

  return (
    <>
      {fields.map((field) => {
        const isBranch = field.key === "branch";
        const shared = {
          id: `pipeline-input-${field.key}`,
          name: field.key,
          label: field.label,
          description: isBranch ? form.branchDescription : field.description,
          placeholder: field.placeholder,
          required: isBranch ? form.branchRequired : field.required,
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
        if (field.type === "number") {
          return (
            <NumberField
              key={field.key}
              {...shared}
              value={fieldValue(form, field)}
              onChange={(value) => form.setValue(field.key, value)}
              min={field.min}
              max={field.max}
              step={field.step}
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
