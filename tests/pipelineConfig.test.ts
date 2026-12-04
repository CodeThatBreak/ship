import { describe, expect, it } from "vitest";
import {
  PIPELINE_CONFIG_DEFAULTS,
  PIPELINE_CONFIG_FIELD,
  PIPELINE_CONFIG_FIELDS,
  PIPELINE_CONFIG_KEY,
} from "@/modules/pipelineConfig/constants/pipelineConfig";
import { PipelineConfigSchema } from "@/modules/pipelineConfig/schemas";
import { setPipelineWatchMode } from "@/modules/pipelineConfig/pipelineMode";
import {
  parsePipelineConfigForm,
  pipelineConfigToFormValues,
} from "@/modules/pipelineConfig/utils";

describe("pipeline config contract", () => {
  it("shares defaults and field keys with the runtime schema", () => {
    expect(PipelineConfigSchema.parse({})).toEqual(PIPELINE_CONFIG_DEFAULTS);
    expect(PIPELINE_CONFIG_FIELDS.map((field) => field.key).sort()).toEqual(
      Object.values(PIPELINE_CONFIG_KEY).sort(),
    );
    expect(Object.keys(PipelineConfigSchema.shape).sort()).toEqual(
      Object.values(PIPELINE_CONFIG_KEY).sort(),
    );
  });

  it("exposes the schema's numeric constraints to both editors", () => {
    expect(PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS]).toMatchObject({ min: 1, step: 1 });
    expect(PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.POLL_INTERVAL_SEC]).toMatchObject({ min: 1, step: 1 });
    expect(PIPELINE_CONFIG_FIELD[PIPELINE_CONFIG_KEY.GATE_TIMEOUT_MIN]).toMatchObject({ min: 1, step: 1 });
  });

  it.each([
    { max_fix_attempts: -1 },
    { max_fix_attempts: 1.5 },
    { poll_interval_sec: 0 },
    { poll_interval_sec: 1.5 },
    { gate_timeout_min: 0 },
    { gate_timeout_min: 1.5 },
  ])("rejects invalid numeric config %j", (config) => {
    expect(PipelineConfigSchema.safeParse(config).success).toBe(false);
  });

  it("round-trips typed form values and accepts watch mode", () => {
    const config = PipelineConfigSchema.parse({
      fix_prompt_body: "Fix CI",
      max_fix_attempts: 0,
      poll_interval_sec: 5,
      play_manual_jobs: false,
      auto_trigger_pipeline: false,
      gate_timeout_min: 30,
    });
    const values = pipelineConfigToFormValues(config);

    expect(values).toEqual({
      fix_prompt_body: "Fix CI",
      watch_mode: true,
      max_fix_attempts: "3",
      poll_interval_sec: "5",
      play_manual_jobs: false,
      auto_trigger_pipeline: false,
      gate_timeout_min: "30",
    });
    expect(parsePipelineConfigForm(values)).toEqual({ ok: true, values: config });
  });

  it("keeps Watch Mode independent of the hidden fix budget", () => {
    const values = pipelineConfigToFormValues(PipelineConfigSchema.parse({}));
    expect(parsePipelineConfigForm({ ...values, watch_mode: true, max_fix_attempts: "" }))
      .toEqual({ ok: true, values: PipelineConfigSchema.parse({ max_fix_attempts: 0, fix_prompt_body: "" }) });
  });

  it("requires a positive budget when Watch Mode is off", () => {
    const values = pipelineConfigToFormValues(PipelineConfigSchema.parse({}));
    expect(parsePipelineConfigForm({ ...values, max_fix_attempts: "0" })).toEqual({
      ok: false,
      error: {
        field: "max_fix_attempts",
        message: "Enter a whole number of 1 or more.",
      },
    });
  });

  it("writes a coherent persisted policy when Watch Mode changes", () => {
    expect(setPipelineWatchMode({ max_fix_attempts: 5 }, true)).toEqual({ max_fix_attempts: 0 });
    expect(setPipelineWatchMode({ max_fix_attempts: 0 }, false, 5)).toEqual({ max_fix_attempts: 5 });
    expect(setPipelineWatchMode({}, false)).toEqual({ max_fix_attempts: 3 });
  });

  it("reports a blank numeric input on its own field", () => {
    const values = pipelineConfigToFormValues(PipelineConfigSchema.parse({}));
    const result = parsePipelineConfigForm({ ...values, poll_interval_sec: "" });

    expect(result).toEqual({
      ok: false,
      error: {
        field: "poll_interval_sec",
        message: "Enter a whole number of 1 or more.",
      },
    });
  });
});
