/**
 * Draft graph → React Flow elements. Pure mapping kept out of the canvas
 * component so its render body stays the composition of state and handlers.
 */
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { START_NODE_TEMPLATE_ID, type CanvasPosition } from '../../../draft';
import type { EditorEdge, EditorNode } from '../../../types';
import type { BuilderEdgeData } from '../BuilderEdgeView';
import type { BuilderNodeData } from '../BuilderNodeView';

export type FlowNode = Node<BuilderNodeData>;
export type FlowEdge = Edge<BuilderEdgeData>;
export type MeasuredSize = { width: number; height: number };
export type CanvasPositions = Record<string, { x: number; y: number }>;

export interface BranchChoice {
  label: string;
  description?: string;
  condition?: string;
}

export interface FlowNodesInput {
  nodes: EditorNode[];
  edges: EditorEdge[];
  positions: CanvasPositions;
  selectedNodeKey: string | null;
  readonly: boolean;
  branchChoices?: Record<string, BranchChoice[]>;
  nodeProblems?: Record<string, string[]>;
  onNodeOpen: (key: string) => void;
}

export function toFlowNodes(input: FlowNodesInput, measured: Record<string, MeasuredSize>): FlowNode[] {
  return input.nodes.map(n => ({
    id: n.key,
    type: 'template',
    position: input.positions[n.key] ?? { x: 0, y: 0 },
    measured: measured[n.key],
    selected: input.selectedNodeKey === n.key,
    data: {
      node: n,
      selected: input.selectedNodeKey === n.key,
      readonly: input.readonly,
      unlinked: input.edges.every(e => e.from !== n.key && e.to !== n.key),
      choices: input.branchChoices?.[n.key],
      problems: input.nodeProblems?.[n.key],
      onOpen: input.onNodeOpen,
    },
    draggable: !input.readonly,
    connectable: !input.readonly,
    // keyboard deletes respect editability; the Start node is never
    // deletable (the page guards this too)
    deletable: !input.readonly && n.nodeTemplateId !== START_NODE_TEMPLATE_ID,
  }));
}

export interface FlowEdgesInput {
  edges: EditorEdge[];
  selectedEdgeIndex: number | null;
  readonly: boolean;
  edgeProblems?: Record<number, string>;
  /** edge index → the chip's canvas point (edgeLabelPositions), so chips in the
   *  gaps between cards instead of under them */
  labelPositions?: Record<number, CanvasPosition>;
  /** edge index → a precomputed loop-back route (loopEdgeRoutes) that passes
   *  underneath the cards in the span instead of behind them */
  edgePaths?: Record<number, string>;
  onEdgeOpen: (index: number) => void;
}

export function toFlowEdges(input: FlowEdgesInput): FlowEdge[] {
  return input.edges.map((e, i) => {
    const selected = input.selectedEdgeIndex === i;
    return {
      id: `edge${i}`,
      type: 'template',
      source: e.from,
      target: e.to,
      selected,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: selected ? '#3b82f6' : '#64748b',
        width: 16,
        height: 16,
      },
      deletable: !input.readonly,
      data: {
        edge: e,
        selected,
        problem: input.edgeProblems?.[i],
        labelPosition: input.labelPositions?.[i],
        path: input.edgePaths?.[i],
        onOpen: input.onEdgeOpen,
      },
    };
  });
}
