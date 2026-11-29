import { z } from "zod";
import {
  PIPELINE_CONFIG_DEFAULTS,
  PIPELINE_CONFIG_KEY,
} from "./constants/pipelineConfig";

/** One client-safe schema for template, in-flow, and server-side validation. */
export const PipelineConfigSchema = z.object({
  [PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY]: z.string().optional(),
  [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: z
    .number()
    .int()
    .min(0)
    .default(PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]),
  [PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]: z
    .number()
    .int()
    .min(1)
    .default(PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]),
  [PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]: z
    .boolean()
    .default(PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]),
  [PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]: z
    .boolean()
    .default(PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]),
  [PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]: z
    .number()
    .int()
    .min(1)
    .default(PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]),
});
