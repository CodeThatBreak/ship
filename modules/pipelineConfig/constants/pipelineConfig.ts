import type { PipelineConfigField } from "../types";

/** The pipeline node's persisted config vocabulary, shared by the engine and both UIs. */
export const PIPELINE_CONFIG_KEY = {
  FIX_PROMPT_BODY: "fix_prompt_body",
  MAX_FIX_ATTEMPTS: "max_fix_attempts",
  POLL_INTERVAL_SEC: "poll_interval_sec",
  PLAY_MANUAL_JOBS: "play_manual_jobs",
  AUTO_TRIGGER_PIPELINE: "auto_trigger_pipeline",
  GATE_TIMEOUT_MIN: "gate_timeout_min",
} as const;

export const PIPELINE_NODE_TYPE = "pipeline";

/** Authoring-only key: the numeric zero encoding never appears in product UI or exported YAML. */
export const PIPELINE_WATCH_MODE_KEY = "watch_mode";

export type PipelineConfigKey =
  (typeof PIPELINE_CONFIG_KEY)[keyof typeof PIPELINE_CONFIG_KEY];

export const PIPELINE_CONFIG_DEFAULTS = {
  [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: 3,
  [PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]: 20,
  [PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]: true,
  [PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]: true,
  [PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]: 80,
} as const satisfies Record<
  Exclude<PipelineConfigKey, "fix_prompt_body">,
  number | boolean
>;

export const PIPELINE_WATCH_MODE_LABEL = "Watch Mode";

export const PIPELINE_WATCH_MODE_HELP =
  "Record CI results and let the workflow continue without fixing failures. Starting pipelines and playing manual jobs still follow their own settings.";

/** Authored labels/help are identical in the template editor and run panel. */
export const PIPELINE_CONFIG_FIELD = {
  [PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]: {
    key: PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS,
    label: "Max fix attempts",
    type: "number",
    help: "How many fix agents may run when a pipeline fails.",
    min: 1,
    step: 1,
  },
  [PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]: {
    key: PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC,
    label: "Poll interval (seconds)",
    type: "number",
    help: "How often the gate checks the pipeline while it waits.",
    min: 1,
    step: 1,
  },
  [PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS]: {
    key: PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS,
    label: "Play manual jobs",
    type: "boolean",
    help: "Press play on manual jobs through the git host API.",
  },
  [PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE]: {
    key: PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE,
    label: "Start missing pipelines",
    type: "boolean",
    help: "Start a pipeline through the git host when the merge request has none.",
  },
  [PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]: {
    key: PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN,
    label: "Gate timeout (minutes)",
    type: "number",
    help: "Fail the gate after waiting this long. In Watch Mode, the timeout is recorded and the workflow continues.",
    min: 1,
    step: 1,
  },
  [PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY]: {
    key: PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY,
    label: "Fix-run prompt body",
    type: "text",
    help: "Instructions for automatic CI fixes. DevFlow appends its required push and checkout rules.",
  },
} as const satisfies Record<PipelineConfigKey, PipelineConfigField>;

export const PIPELINE_CONFIG_FIELDS: readonly PipelineConfigField[] =
  Object.values(PIPELINE_CONFIG_FIELD);
