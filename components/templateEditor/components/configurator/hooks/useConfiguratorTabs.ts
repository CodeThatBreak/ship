'use client';
import { useState } from 'react';
import type { EditorNode, NodeContract } from '../../../types';
import { promptEditorKeys } from '../../../configFieldLogic';
import { BUILTIN_TEMPLATE_ID, CATALOG_KEY, NODE_KIND } from '@/constants/nodeKind';

export const CONFIGURATOR_TAB = {
  TRIGGER: 'trigger',
  INPUTS: 'inputs',
  PROMPT: 'prompt',
  VERIFICATION: 'verification',
  CONFIG: 'config',
  CONTRACT: 'contract',
  OUTPUT: 'output',
} as const;

export type ConfiguratorTab = (typeof CONFIGURATOR_TAB)[keyof typeof CONFIGURATOR_TAB];

export const TAB_LABELS: Record<ConfiguratorTab, string> = {
  [CONFIGURATOR_TAB.TRIGGER]: 'Run',
  [CONFIGURATOR_TAB.INPUTS]: 'Inputs',
  [CONFIGURATOR_TAB.PROMPT]: 'Prompt',
  [CONFIGURATOR_TAB.VERIFICATION]: 'Verification',
  [CONFIGURATOR_TAB.CONFIG]: 'Settings',
  [CONFIGURATOR_TAB.CONTRACT]: 'Data contract',
  [CONFIGURATOR_TAB.OUTPUT]: 'Start fields',
};

const isStartNode = (node: EditorNode): boolean =>
  node.nodeTemplateId === BUILTIN_TEMPLATE_ID.START ||
  (node.isBuiltin && (node.catalogName ?? '').toLowerCase() === CATALOG_KEY.START);

const hasPromptFields = (contract: NodeContract | null): boolean =>
  (contract?.config?.fields ?? []).some(field => promptEditorKeys.has(field.key));

/** The verify kind configures its verification work on a dedicated tab — the
 *  brief edits as the prompt surface there, so no separate Prompt tab. */
const isVerifyNode = (node: EditorNode): boolean => node.kind === NODE_KIND.VERIFY;

/** Open on the work a node is usually selected to edit, not its trigger. */
export const pickInitialConfiguratorTab = (node: EditorNode, contract: NodeContract | null): ConfiguratorTab => {
  if (isStartNode(node)) return CONFIGURATOR_TAB.TRIGGER;
  if (isVerifyNode(node)) return CONFIGURATOR_TAB.VERIFICATION;
  if (hasPromptFields(contract)) return CONFIGURATOR_TAB.PROMPT;
  return CONFIGURATOR_TAB.CONFIG;
};

export const configuratorTabsFor = (node: EditorNode, contract: NodeContract | null): readonly ConfiguratorTab[] => {
  if (isStartNode(node)) {
    return [CONFIGURATOR_TAB.TRIGGER, CONFIGURATOR_TAB.OUTPUT];
  }
  if (isVerifyNode(node)) {
    return [
      CONFIGURATOR_TAB.VERIFICATION,
      CONFIGURATOR_TAB.CONFIG,
      CONFIGURATOR_TAB.INPUTS,
      CONFIGURATOR_TAB.TRIGGER,
      CONFIGURATOR_TAB.CONTRACT,
    ];
  }
  if (hasPromptFields(contract)) {
    return [
      CONFIGURATOR_TAB.PROMPT,
      CONFIGURATOR_TAB.CONFIG,
      CONFIGURATOR_TAB.INPUTS,
      CONFIGURATOR_TAB.TRIGGER,
      CONFIGURATOR_TAB.CONTRACT,
    ];
  }
  return [CONFIGURATOR_TAB.CONFIG, CONFIGURATOR_TAB.INPUTS, CONFIGURATOR_TAB.TRIGGER, CONFIGURATOR_TAB.CONTRACT];
};

/** What the initial-pick reset is keyed on: which node is configured and
 *  whether its contract has settled (pending/errored contracts render as
 *  `null`, so the pick initially runs without the prompt fields). The node
 *  object and the contract view are rebuilt on every field patch, so keying
 *  a reset on them re-picked the initial tab per keystroke — the drawer
 *  jumped back to the first tab whenever any value changed. */
const pickSignature = (node: EditorNode, contract: NodeContract | null): string =>
  `${node.key}:${contract === null ? 'pending' : 'resolved'}`;

export const useConfiguratorTabs = ({ node, contract }: { node: EditorNode; contract: NodeContract | null }) => {
  const [settledSignature, setSettledSignature] = useState(() => pickSignature(node, contract));
  const [tab, setTab] = useState(() => pickInitialConfiguratorTab(node, contract));

  // Re-pick only when a different node opens, or once its contract first
  // settles. Adjusting during render keeps the reset out of an effect.
  const signature = pickSignature(node, contract);
  if (signature !== settledSignature) {
    setSettledSignature(signature);
    setTab(pickInitialConfiguratorTab(node, contract));
  }

  return { tab, setTab, tabs: configuratorTabsFor(node, contract) };
};
