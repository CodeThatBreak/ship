"use client";

import {
  PIPELINE_CONFIG_KEY,
  PIPELINE_WATCH_MODE_KEY,
} from "@/modules/pipelineConfig/constants/pipelineConfig";
import { PipelineWatchModeField } from "@/modules/pipelineConfig/components/PipelineWatchModeField";
import {
  isPipelineWatchMode,
  setPipelineWatchMode,
} from "@/modules/pipelineConfig/pipelineMode";
import type { EditorNode } from "../../../types";
import { type ConfigFieldDef, writeConfig } from "../../../configFieldLogic";
import { ConfigFieldRow } from "./fields/components/ConfigFieldRow";

/** Pipeline-specific mode + budget authoring; zero is never a requested input. */
export function PipelinePolicyFields({
  node,
  field,
  defaults,
  onChange,
}: {
  node: EditorNode;
  field: ConfigFieldDef;
  defaults: Record<string, unknown>;
  onChange: (patch: Partial<EditorNode>) => void;
}) {
  const effectiveConfig = { ...defaults, ...node.config };
  const watchMode = isPipelineWatchMode(effectiveConfig);
  const changeWatchMode = (value: boolean) => {
    onChange({
      config: setPipelineWatchMode(
        node.config,
        value,
        defaults[PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS],
      ),
    });
  };

  return (
    <>
      <PipelineWatchModeField
        id={`pipeline-watch-mode-${node.key}`}
        name={PIPELINE_WATCH_MODE_KEY}
        size="sm"
        value={watchMode}
        onChange={changeWatchMode}
      />
      {!watchMode && (
        <ConfigFieldRow
          field={field}
          value={node.config[field.key]}
          defaultValue={defaults[field.key]}
          onChange={(value) => {
            // A typed zero still produces a coherent state, but the UI never
            // asks for it and immediately reveals the Watch Mode choice.
            if (value === 0) {
              changeWatchMode(true);
              return;
            }
            onChange({ config: writeConfig(node.config, field.key, value) });
          }}
        />
      )}
    </>
  );
}
