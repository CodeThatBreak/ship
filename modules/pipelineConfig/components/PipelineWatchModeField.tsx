"use client";

import { SwitchField } from "@/components/ui/formFields/SwitchField";
import type { SwitchFieldProps } from "@/types/formFields";
import {
  PIPELINE_WATCH_MODE_HELP,
  PIPELINE_WATCH_MODE_LABEL,
} from "../constants/pipelineConfig";

export type PipelineWatchModeFieldProps = Omit<
  SwitchFieldProps,
  "label" | "description"
>;

/** The product-facing mode control; the persisted zero budget stays hidden. */
export function PipelineWatchModeField({
  id,
  className,
  ...props
}: PipelineWatchModeFieldProps) {
  return (
    <SwitchField
      {...props}
      id={id}
      className={className}
      label={PIPELINE_WATCH_MODE_LABEL}
      description={PIPELINE_WATCH_MODE_HELP}
    />
  );
}
