import { describe, expect, it } from "vitest";
import {
  CONFIGURATOR_TAB,
  configuratorTabsFor,
  pickInitialConfiguratorTab,
} from "@/components/templateEditor/components/configurator/hooks/useConfiguratorTabs";
import type { EditorNode, NodeContract } from "@/components/templateEditor/types";

const node: EditorNode = {
  key: "agent",
  nodeTemplateId: "draft:agent",
  label: "Agent",
  trigger: { type: "manual" },
  joinMode: "all",
  config: {},
  inputMap: {},
  kind: "agent",
  icon: null,
  catalogName: "Agent",
  isBuiltin: false,
};

const contract: NodeContract = {
  key: "agent",
  label: "Agent",
  kind: "agent",
  input: {},
  output: {},
  supportsApprovalTrigger: true,
  config: {
    fields: [
      { key: "mode", label: "Mode", type: "select" },
      { key: "prompt", label: "Prompt", type: "text" },
    ],
  },
};

describe("node configurator tabs", () => {
  it("opens prompt-carrying nodes on the prompt, even when they already have config", () => {
    expect(pickInitialConfiguratorTab({ ...node, config: { mode: "agent" } }, contract)).toBe(
      CONFIGURATOR_TAB.PROMPT,
    );
  });

  it("opens nodes without a prompt on settings", () => {
    const settingsOnly: NodeContract = {
      ...contract,
      config: { fields: [{ key: "mode", label: "Mode", type: "select" }] },
    };
    expect(pickInitialConfiguratorTab(node, settingsOnly)).toBe(CONFIGURATOR_TAB.CONFIG);
  });

  it("opens the start node on run behavior", () => {
    const start: EditorNode = {
      ...node,
      key: "start",
      nodeTemplateId: "nt_start",
      catalogName: "Start",
      isBuiltin: true,
    };
    expect(pickInitialConfiguratorTab(start, null)).toBe(CONFIGURATOR_TAB.TRIGGER);
    expect(configuratorTabsFor(start, null)).toEqual([
      CONFIGURATOR_TAB.TRIGGER,
      CONFIGURATOR_TAB.OUTPUT,
    ]);
  });

  it("puts the everyday editing work before reference and run controls", () => {
    expect(configuratorTabsFor(node, contract)).toEqual([
      CONFIGURATOR_TAB.PROMPT,
      CONFIGURATOR_TAB.CONFIG,
      CONFIGURATOR_TAB.INPUTS,
      CONFIGURATOR_TAB.TRIGGER,
      CONFIGURATOR_TAB.CONTRACT,
    ]);
  });
});
