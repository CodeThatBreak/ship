import {
  PIPELINE_CONFIG_DEFAULTS,
  PIPELINE_CONFIG_KEY,
} from "./constants/pipelineConfig";

/** The persisted zero is an encoding detail; product surfaces use Watch Mode. */
export function isPipelineWatchMode(
  config: { max_fix_attempts?: unknown } | null | undefined,
): boolean {
  return config?.max_fix_attempts === 0;
}

function positiveFixAttempts(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/** Write one coherent persisted policy when the authoring toggle changes. */
export function setPipelineWatchMode(
  config: Record<string, unknown> | null | undefined,
  watchMode: boolean,
  defaultAttempts: unknown = PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS],
): Record<string, unknown> {
  if (watchMode) {
    return { ...(config ?? {}), [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: 0 };
  }
  const currentAttempts = config?.max_fix_attempts;
  const attempts = positiveFixAttempts(currentAttempts)
    ? currentAttempts
    : positiveFixAttempts(defaultAttempts)
      ? defaultAttempts
      : PIPELINE_CONFIG_DEFAULTS[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS];
  return { ...(config ?? {}), [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: attempts };
}
