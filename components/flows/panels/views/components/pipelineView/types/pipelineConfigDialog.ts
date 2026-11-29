import type { UseFormStateResult } from "@/hooks/useFormState";
import type {
  PipelineConfigFormError,
  PipelineConfigFormValues,
} from "@/modules/pipelineConfig/types";

export type PipelineConfigFormState = UseFormStateResult<
  PipelineConfigFormValues,
  PipelineConfigFormError
> & { isSubmitting: boolean };
