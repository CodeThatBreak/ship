'use client';
/**
 * The canvas minimap (a dock preference): nodes tint by selection state.
 */
import { MiniMap } from '@xyflow/react';
import type { BuilderNodeData } from '../BuilderNodeView';

export function CanvasMiniMap() {
  return (
    <MiniMap
      pannable
      position="bottom-right"
      className="!border !border-border !rounded-lg !bg-card overflow-hidden"
      nodeColor={() => '#52525b'}
      nodeStrokeColor={n => ((n.data as BuilderNodeData | undefined)?.selected ? '#3b82f6' : 'transparent')}
      maskColor="oklch(0.141 0.005 285.823 / 0.6)"
    />
  );
}
