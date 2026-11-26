"use client";
import { useState } from "react";
import {
  ArrowLeftRight,
  ClipboardList,
  ListChecks,
  MessageSquareText,
  SlidersHorizontal,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { EditorNode, NodeContract } from "../../../types";
import { promptEditorKeys } from '../../../configFieldLogic';

export const CONFIGURATOR_TAB = {
  TRIGGER: "trigger",
  INPUTS: "inputs",
  PROMPT: "prompt",
  CONFIG: "config",
  CONTRACT: "contract",
  OUTPUT: "output",
} as const;

export type ConfiguratorTab = (typeof CONFIGURATOR_TAB)[keyof typeof CONFIGURATOR_TAB];

export const TAB_LABELS: Record<ConfiguratorTab, string> = {
  [CONFIGURATOR_TAB.TRIGGER]: "Trigger",
  [CONFIGURATOR_TAB.INPUTS]: "Inputs",
  [CONFIGURATOR_TAB.PROMPT]: "Prompt",
  [CONFIGURATOR_TAB.CONFIG]: "Config",
  [CONFIGURATOR_TAB.CONTRACT]: "Inputs & outputs",
  [CONFIGURATOR_TAB.OUTPUT]: "Start fields",
};

/** Icon paired with each tab label in the configurator's tab strip. */
export const TAB_ICONS: Record<ConfiguratorTab, LucideIcon> = {
  [CONFIGURATOR_TAB.TRIGGER]: Zap,
  [CONFIGURATOR_TAB.INPUTS]: ArrowLeftRight,
  [CONFIGURATOR_TAB.PROMPT]: MessageSquareText,
  [CONFIGURATOR_TAB.CONFIG]: SlidersHorizontal,
  [CONFIGURATOR_TAB.CONTRACT]: ListChecks,
  [CONFIGURATOR_TAB.OUTPUT]: ClipboardList,
};

import { BUILTIN_TEMPLATE_ID, CATALOG_KEY } from "@/constants/nodeKind";

const isStartNode = (node: EditorNode): boolean =>
  node.nodeTemplateId === BUILTIN_TEMPLATE_ID.START ||
  (node.isBuiltin && (node.catalogName ?? "").toLowerCase() === CATALOG_KEY.START);

const pickInitialTab = (
  node: EditorNode,
  contract: NodeContract | null,
): ConfiguratorTab => {
  if (isStartNode(node)) return CONFIGURATOR_TAB.TRIGGER;
  const emptyConfig = Object.keys(node.config ?? {}).length === 0;
  const hasPrompt = (contract?.config?.fields ?? []).some((f) =>
    promptEditorKeys.has(f.key),
  );
  if (emptyConfig && hasPrompt) return CONFIGURATOR_TAB.PROMPT;
  if (emptyConfig) return CONFIGURATOR_TAB.CONFIG;
  return CONFIGURATOR_TAB.TRIGGER;
};

/** What the initial-pick reset is keyed on: which node is configured and
 *  whether its contract has settled (pending/errored contracts render as
 *  `null`, so the pick initially runs without the prompt fields). The node
 *  object and the contract view are rebuilt on every field patch, so keying
 *  a reset on them re-picked the initial tab per keystroke — the drawer
 *  jumped back to the first tab whenever any value changed. */
const pickSignature = (node: EditorNode, contract: NodeContract | null): string =>
  `${node.key}:${contract === null ? "pending" : "resolved"}`;

export const useConfiguratorTabs = ({
  node,
  contract,
}: {
  node: EditorNode;
  contract: NodeContract | null;
}) => {
  const [settledSignature, setSettledSignature] = useState(() =>
    pickSignature(node, contract),
  );
  const [tab, setTab] = useState(() => pickInitialTab(node, contract));

  // re-pick ONLY when a different node opens, or once its contract first
  // settles (the pick needs the contract's prompt fields). Adjusted during
  // render (the documented derive-state pattern) so the reset can't fire on
  // every field patch, where `node`/`contract` are rebuilt each time.
  const signature = pickSignature(node, contract);
  if (signature !== settledSignature) {
    setSettledSignature(signature);
    setTab(pickInitialTab(node, contract));
  }

  const hasPromptFields = (contract?.config?.fields ?? []).some((f) =>
    promptEditorKeys.has(f.key),
  );
  const start = isStartNode(node);
  const tabs: readonly ConfiguratorTab[] = start
    ? [CONFIGURATOR_TAB.TRIGGER, CONFIGURATOR_TAB.OUTPUT]
    : hasPromptFields
      ? [
          CONFIGURATOR_TAB.TRIGGER,
          CONFIGURATOR_TAB.INPUTS,
          CONFIGURATOR_TAB.PROMPT,
          CONFIGURATOR_TAB.CONFIG,
          CONFIGURATOR_TAB.CONTRACT,
        ]
      : [
          CONFIGURATOR_TAB.TRIGGER,
          CONFIGURATOR_TAB.INPUTS,
          CONFIGURATOR_TAB.CONFIG,
          CONFIGURATOR_TAB.CONTRACT,
        ];

  return { tab, setTab, tabs };
};
