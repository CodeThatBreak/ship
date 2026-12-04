import {
  PIPELINE_CONFIG_KEY,
  PIPELINE_WATCH_MODE_KEY,
} from "./constants/pipelineConfig";
import { isPipelineWatchMode } from "./pipelineMode";

/** Export the product-facing mode alias instead of the zero-budget encoding. */
export function pipelineConfigToYaml(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const rest = { ...config };
  const maxFixAttempts = rest[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS];
  delete rest[PIPELINE_WATCH_MODE_KEY];
  delete rest[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS];
  if (isPipelineWatchMode(config)) {
    return { ...rest, [PIPELINE_WATCH_MODE_KEY]: true };
  }
  if (maxFixAttempts === undefined) return rest;
  return { ...rest, [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: maxFixAttempts };
}

/** Normalize the authoring alias at the YAML boundary before config validation. */
export function pipelineConfigFromYaml(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const watchMode = config[PIPELINE_WATCH_MODE_KEY];
  if (watchMode === undefined) return config;
  if (typeof watchMode !== "boolean") {
    throw new Error("watch_mode must be true or false");
  }

  const persistedConfig = { ...config };
  delete persistedConfig[PIPELINE_WATCH_MODE_KEY];
  const maxFixAttempts = persistedConfig[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS];
  if (watchMode) {
    if (maxFixAttempts !== undefined && maxFixAttempts !== 0) {
      throw new Error("Watch Mode cannot be combined with a positive max_fix_attempts value");
    }
    return { ...persistedConfig, [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: 0 };
  }
  if (maxFixAttempts === 0) {
    throw new Error("Disable Watch Mode by removing max_fix_attempts or setting it to 1 or more");
  }
  return persistedConfig;
}
