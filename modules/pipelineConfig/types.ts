import type { z } from "zod";
import type { PipelineConfigSchema } from "./schemas";

export type PipelineConfig = z.infer<typeof PipelineConfigSchema>;

export type PipelineConfigFieldType =
  | "boolean"
  | "number"
  | "string"
  | "text";

export interface PipelineConfigField {
  key: string;
  label: string;
  type: PipelineConfigFieldType;
  help: string;
  min?: number;
  max?: number;
  step?: number;
}

/** String-backed numeric inputs keep incomplete edits valid form state. */
export interface PipelineConfigFormValues {
  [key: string]: unknown;
  fix_prompt_body: string;
  watch_mode: boolean;
  max_fix_attempts: string;
  poll_interval_sec: string;
  play_manual_jobs: boolean;
  auto_trigger_pipeline: boolean;
  gate_timeout_min: string;
}

export interface PipelineConfigFormError {
  field: string;
  message: string;
}

export type PipelineConfigFormParseResult =
  | { ok: true; values: PipelineConfig }
  | { ok: false; error: PipelineConfigFormError };
