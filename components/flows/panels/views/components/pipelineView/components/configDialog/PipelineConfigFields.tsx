"use client";

import { NumberField } from "@/components/ui/formFields/NumberField";
import { SwitchField } from "@/components/ui/formFields/SwitchField";
import { TextAreaField } from "@/components/ui/formFields/TextAreaField";
import {
  PIPELINE_CONFIG_FIELD,
  PIPELINE_CONFIG_KEY,
  PIPELINE_WATCH_MODE_KEY,
} from "@/modules/pipelineConfig/constants/pipelineConfig";
import { PipelineWatchModeField } from "@/modules/pipelineConfig/components/PipelineWatchModeField";
import type { PipelineConfigFormState } from "../../types/pipelineConfigDialog";

function fieldError(
  form: PipelineConfigFormState,
  field: string,
): string | undefined {
  return form.validationError?.field === field
    ? form.validationError.message
    : undefined;
}

export function PipelineConfigFields({ form }: { form: PipelineConfigFormState }) {
  const disabled = form.isSubmitting;
  const watchMode = form.values.watch_mode;
  const maxFixAttempts = PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS];
  const pollInterval = PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC];
  const playManualJobs = PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS];
  const autoTriggerPipeline = PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE];
  const gateTimeout = PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN];
  const fixPromptBody = PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY];

  return (
    <>
      <fieldset className="grid gap-5 border-0 p-0 m-0">
        <legend className="mb-1 text-sm font-medium">CI behavior</legend>
        <PipelineWatchModeField
          id="pipeline-watch-mode"
          name={PIPELINE_WATCH_MODE_KEY}
          value={watchMode}
          onChange={(value) => form.setValue(PIPELINE_WATCH_MODE_KEY, value)}
          disabled={disabled}
          error={fieldError(form, PIPELINE_WATCH_MODE_KEY)}
        />
        <NumberField
          id="pipeline-poll-interval"
          name={PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC}
          label={pollInterval.label}
          description={pollInterval.help}
          value={form.values.poll_interval_sec}
          onChange={(value) => form.setValue(PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC, value)}
          min={pollInterval.min}
          step={pollInterval.step}
          required
          disabled={disabled}
          error={fieldError(form, PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC)}
        />
        <SwitchField
          id="pipeline-play-manual-jobs"
          name={PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS}
          label={playManualJobs.label}
          description={playManualJobs.help}
          value={form.values.play_manual_jobs}
          onChange={(value) => form.setValue(PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS, value)}
          disabled={disabled}
          error={fieldError(form, PIPELINE_CONFIG_KEY.PLAY_MANUAL_JOBS)}
        />
        <SwitchField
          id="pipeline-auto-trigger"
          name={PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE}
          label={autoTriggerPipeline.label}
          description={autoTriggerPipeline.help}
          value={form.values.auto_trigger_pipeline}
          onChange={(value) => form.setValue(PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE, value)}
          disabled={disabled}
          error={fieldError(form, PIPELINE_CONFIG_KEY.AUTO_TRIGGER_PIPELINE)}
        />
        <NumberField
          id="pipeline-gate-timeout"
          name={PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN}
          label={gateTimeout.label}
          description={gateTimeout.help}
          value={form.values.gate_timeout_min}
          onChange={(value) => form.setValue(PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN, value)}
          min={gateTimeout.min}
          step={gateTimeout.step}
          required
          disabled={disabled}
          error={fieldError(form, PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN)}
        />
      </fieldset>

      {!watchMode && (
        <fieldset className="grid gap-5 border-0 p-0 m-0">
          <legend className="mb-1 text-sm font-medium">Automatic fixes</legend>
          <NumberField
            id="pipeline-max-fix-attempts"
            name={PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS}
            label={maxFixAttempts.label}
            description={maxFixAttempts.help}
            value={form.values.max_fix_attempts}
            onChange={(value) => form.setValue(PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS, value)}
            min={maxFixAttempts.min}
            step={maxFixAttempts.step}
            required
            disabled={disabled}
            error={fieldError(form, PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS)}
          />
          <TextAreaField
            id="pipeline-fix-prompt-body"
            name={PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY}
            label={fixPromptBody.label}
            description={fixPromptBody.help}
            value={form.values.fix_prompt_body}
            onChange={(value) => form.setValue(PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY, value)}
            rows={5}
            disabled={disabled}
            error={fieldError(form, PIPELINE_CONFIG_KEY.FIX_PROMPT_BODY)}
            inputClassName="font-mono text-[12.5px]"
          />
        </fieldset>
      )}
    </>
  );
}
