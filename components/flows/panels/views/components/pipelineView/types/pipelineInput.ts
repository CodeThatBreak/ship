import type { UseFormStateResult } from "@/hooks/useFormState";

export type PipelineInputFieldType = "text" | "textarea" | "number";

export interface PipelineInputField {
  key: string;
  label: string;
  type: PipelineInputFieldType;
  description?: string;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
}

/** String-backed values keep incomplete numeric/text edits valid form state. */
export interface PipelineInputValues {
  [key: string]: unknown;
  branch: string;
  guidance: string;
}

export interface PipelineInputFormError {
  field: string;
  message: string;
}

export type PipelineInputFormState = UseFormStateResult<
  PipelineInputValues,
  PipelineInputFormError
> & {
  isSubmitting: boolean;
  branchRequired: boolean;
  branchDescription: string;
  showFixGuidance: boolean;
};
