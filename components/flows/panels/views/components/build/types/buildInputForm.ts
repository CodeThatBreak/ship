import type { UseFormStateResult } from "@/hooks/useFormState";

export type BuildInputFieldType = "text" | "textarea";

export interface BuildInputField {
  key: string;
  label: string;
  type: BuildInputFieldType;
  description?: string;
  placeholder?: string;
  required?: boolean;
}

/** String-backed values keep incomplete edits valid form state. */
export interface BuildInputValues {
  [key: string]: unknown;
  plan: string;
  branch: string;
}

export interface BuildInputFormError {
  field: string;
  message: string;
}

export type BuildInputFormState = UseFormStateResult<
  BuildInputValues,
  BuildInputFormError
> & {
  isSubmitting: boolean;
};
