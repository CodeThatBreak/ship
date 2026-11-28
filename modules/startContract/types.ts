import type { FormFieldType } from "@/constants/formFieldTypes";
import type { z } from "zod";
import type { StartContractFieldSchema } from "./schemas";

export type StartFieldType = FormFieldType;
export type StartContractField = z.infer<typeof StartContractFieldSchema>;

export type StartContractValidationFailure = {
  ok: false;
  error: string;
  /** The contract field that failed, when the error belongs to one input. */
  fieldKey?: string;
};

export type StartContractValidationResult =
  | { ok: true; values: Record<string, unknown> }
  | StartContractValidationFailure;
