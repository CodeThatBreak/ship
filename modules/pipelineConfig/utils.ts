import {
  PIPELINE_CONFIG_DEFAULTS,
  PIPELINE_CONFIG_KEY,
  PIPELINE_WATCH_MODE_KEY,
  type PipelineConfigKey,
} from "./constants/pipelineConfig";
import { isPipelineWatchMode } from "./pipelineMode";
import { PipelineConfigSchema } from "./schemas";
import type {
  PipelineConfig,
  PipelineConfigFormError,
  PipelineConfigFormParseResult,
  PipelineConfigFormValues,
} from "./types";

const PIPELINE_CONFIG_ERROR_MESSAGES: Record<PipelineConfigKey, string> = {
  [PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY]: "Enter text for the fix-run prompt.",
  [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: "Enter a whole number of 1 or more.",
  [PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]: "Enter a whole number of 1 or more.",
  [PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]: "Choose whether manual jobs should be played.",
  [PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]: "Choose whether missing pipelines should start automatically.",
  [PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]: "Enter a whole number of 1 or more.",
};

function isPipelineConfigKey(value: string): value is PipelineConfigKey {
  return Object.values(PIPELINE_CONFIG_KEY).some((key) => key === value);
}

function numberValue(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

export function pipelineConfigToFormValues(
  config: PipelineConfig,
): PipelineConfigFormValues {
  const watchMode = isPipelineWatchMode(config);
  const maxFixAttempts = watchMode
    ? PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]
    : config.max_fix_attempts;
  return {
    [PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY]: config.fix_prompt_body ?? "",
    [PIPELINE_WATCH_MODE_KEY]: watchMode,
    [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: String(maxFixAttempts),
    [PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]: String(config.poll_interval_sec),
    [PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]: config.play_manual_jobs,
    [PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]: config.auto_trigger_pipeline,
    [PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]: String(config.gate_timeout_min),
  };
}

/** Convert the typed form back to the node's wire config, validating once. */
export function parsePipelineConfigForm(
  values: PipelineConfigFormValues,
): PipelineConfigFormParseResult {
  const parsed = PipelineConfigSchema.safeParse({
    [PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY]: values.fix_prompt_body,
    [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: values.watch_mode
      ? 0
      : numberValue(values.max_fix_attempts),
    [PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]: numberValue(values.poll_interval_sec),
    [PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]: values.play_manual_jobs,
    [PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]: values.auto_trigger_pipeline,
    [PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]: numberValue(values.gate_timeout_min),
  });
  if (parsed.success) {
    if (!values.watch_mode && parsed.data.max_fix_attempts < 1) {
      return {
        ok: false,
        error: {
          field: PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS,
          message: PIPELINE_CONFIG_ERROR_MESSAGES[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS],
        },
      };
    }
    return { ok: true, values: parsed.data };
  }

  const issue = parsed.error.issues[0];
  const issueKey = issue?.path[0];
  if (typeof issueKey === "string" && isPipelineConfigKey(issueKey)) {
    const error: PipelineConfigFormError = {
      field: issueKey,
      message: PIPELINE_CONFIG_ERROR_MESSAGES[issueKey],
    };
    return { ok: false, error };
  }

  return {
    ok: false,
    error: {
      field: "form",
      message: "Check the pipeline settings and try again.",
    },
  };
}
