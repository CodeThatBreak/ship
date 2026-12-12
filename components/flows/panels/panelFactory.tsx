'use client';
import type { ComponentType } from 'react';
import type { Node } from '@/types/flow';
import PlanNodeChat from '../components/plan/PlanNodeChat';
import PlanView from '../components/plan/PlanView';
import AgentView from './views/components/agentView/AgentView';
import BuildView from './views/components/BuildView';
import DeclarativeView from './views/components/DeclarativeView';
import { GenericDeclarativePanel } from './components/node/GenericDeclarativePanel';
import NodeChat from './components/node/NodeChat';
import { isAgenticNode } from './utils/isAgenticNode';
import PipelineView from './views/components/pipelineView/PipelineView';
import ResolveView from './views/components/ResolveView';
import ReviewView from './views/components/ReviewView';
import StartView from './views/components/startView/StartView';
import { VerifyView } from './views/components/verifyView/VerifyView';

/**
 * The node workspace factory (§3.1's registry, resolved explicitly): a
 * node's panel is looked up from its builtin def key (`node.type`) or its
 * declarative kind (`node.kind`), and its chat rail from the node contract's
 * capabilities — `refinable` marks the agent-backed nodes that can converse,
 * and `chatMode: "plan"` swaps in the plan feature's composer-driven rail
 * (docs/plan-conversation-refine.md). No node-key switches, no import
 * side-effects — adding a panel is one entry in a table below.
 */

/** The workspace a node's column resolves into: a panel plus, when the node
 *  contract says so, its chat rail. */
export interface NodeWorkspace {
  panel: ComponentType;
  chat: ComponentType | null;
}

/** Panels keyed by builtin def key (node.type). */
const PANEL_BY_TYPE: Record<string, ComponentType> = {
  plan: PlanView,
  review: ReviewView,
  build: BuildView,
  pipeline: PipelineView,
  resolve: ResolveView,
  start: StartView,
};

/** Panels keyed by declarative kind (node.kind) — checked after the def key. */
const PANEL_BY_KIND: Record<string, ComponentType> = {
  agent: AgentView,
  decision: DeclarativeView,
  http: DeclarativeView,
  script: DeclarativeView,
  verify: VerifyView,
};

/** The chat rail for the node's chat-capability grade (or null: nothing to converse with). */
const resolveChat = (node: Node): ComponentType | null => {
  if (!isAgenticNode(node)) return null;
  return node.capabilities?.chatMode === 'plan' ? PlanNodeChat : NodeChat;
};

/** The workspace serving this node — every node resolves to a panel; unknown
 *  declarative kinds get the generic panel and its capability-driven chat rail. */
export function resolveNodePanel(node: Node): NodeWorkspace {
  const panel =
    PANEL_BY_TYPE[node.type] ?? (node.kind ? PANEL_BY_KIND[node.kind] : undefined) ?? GenericDeclarativePanel;
  return { panel, chat: resolveChat(node) };
}
