'use client';
/**
 * Routes React Flow's node/edge change events back to the page: position
 * drags, ResizeObserver dimensions, and keyboard removes. Selection styling is
 * derived; clicks open the edge drawer.
 */
import { useCallback } from 'react';
import type { EdgeChange, NodeChange } from '@xyflow/react';
import { edgeIndexOf } from '../BuilderEdgeView';
import type { FlowEdge, FlowNode } from '../utils/flowElements';

export interface FlowChangesDeps {
  adopt: (id: string, size: { width: number; height: number }) => void;
  forget: (id: string) => void;
  onNodeRemove?: (key: string) => void;
  onNodeMove: (key: string, x: number, y: number) => void;
  onNodeDragStop?: (key: string, x: number, y: number) => void;
  onEdgeRemove?: (index: number) => void;
}

export function useFlowChanges({
  adopt,
  forget,
  onNodeRemove,
  onNodeMove,
  onNodeDragStop,
  onEdgeRemove,
}: FlowChangesDeps) {
  const onNodesChange = useCallback(
    (changes: NodeChange<FlowNode>[]) => {
      for (const c of changes) {
        // Backspace/Delete on a selected node — the page applies it to the
        // draft (removing the node and its edges); positions keep autosaving
        if (c.type === 'remove') {
          forget(c.id);
          onNodeRemove?.(c.id);
          continue;
        }
        // The ResizeObserver's dimensions change must be written back onto the
        // controlled nodes (see React Flow's applyNodeChanges). Without it the
        // recreated nodes are unmeasured and React Flow logs error #015 on drag.
        if (c.type === 'dimensions') {
          if (!c.dimensions) continue;
          adopt(c.id, c.dimensions);
          continue;
        }
        if (c.type !== 'position' || !c.position) continue;
        onNodeMove(c.id, c.position.x, c.position.y);
        if (c.dragging === false) onNodeDragStop?.(c.id, c.position.x, c.position.y);
      }
    },
    [adopt, forget, onNodeMove, onNodeDragStop, onNodeRemove]
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<FlowEdge>[]) => {
      // selection styling is derived — clicks open the edge drawer; keyboard
      // deletes route back to the page by draft-edge index
      for (const c of changes) {
        if (c.type !== 'remove') continue;
        const idx = edgeIndexOf(c.id);
        if (Number.isFinite(idx)) onEdgeRemove?.(idx);
      }
    },
    [onEdgeRemove]
  );

  return { onNodesChange, onEdgesChange };
}
