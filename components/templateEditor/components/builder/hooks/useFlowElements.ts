'use client';
/**
 * Memoized React Flow nodes/edges for the current draft graph + selection.
 */
import { useMemo } from 'react';
import {
  toFlowEdges,
  toFlowNodes,
  type FlowEdgesInput,
  type FlowNodesInput,
  type MeasuredSize,
} from '../utils/flowElements';

type FlowElementsInput = FlowNodesInput & FlowEdgesInput;

export function useFlowElements(input: FlowElementsInput, measured: Record<string, MeasuredSize>) {
  const {
    nodes,
    edges,
    positions,
    selectedNodeKey,
    readonly,
    branchChoices,
    nodeProblems,
    onNodeOpen,
    selectedEdgeIndex,
    edgeProblems,
    labelPositions,
    edgePaths,
    onEdgeOpen,
  } = input;

  const rfNodes = useMemo(
    () =>
      toFlowNodes(
        { nodes, edges, positions, selectedNodeKey, readonly, branchChoices, nodeProblems, onNodeOpen },
        measured
      ),
    [nodes, edges, positions, selectedNodeKey, readonly, branchChoices, nodeProblems, onNodeOpen, measured]
  );

  const rfEdges = useMemo(
    () => toFlowEdges({ edges, selectedEdgeIndex, edgeProblems, labelPositions, edgePaths, onEdgeOpen, readonly }),
    [edges, selectedEdgeIndex, edgeProblems, labelPositions, edgePaths, onEdgeOpen, readonly]
  );

  return { rfNodes, rfEdges };
}
