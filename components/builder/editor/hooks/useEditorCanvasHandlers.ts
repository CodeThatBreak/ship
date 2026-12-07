'use client';
/**
 * Stable canvas callbacks: opening the node/edge drawers, syncing dragged
 * positions and clearing the selection on a pane click.
 */
import { useCallback } from 'react';
import type { EditorActionsApi } from '../types/editorActions';
import type { NodePositionsApi } from '@/components/templateEditor/hooks/useNodePositions';

export interface UseEditorCanvasHandlersOptions {
  actions: EditorActionsApi;
  layout: NodePositionsApi;
}

export function useEditorCanvasHandlers({ actions, layout }: UseEditorCanvasHandlersOptions) {
  const { setNodeDrawer, setEdgeDrawer, setPlacedKey, closeAll } = actions;
  const { setPositions } = layout;

  const onNodeOpen = useCallback(
    (key: string) => {
      setEdgeDrawer(null);
      setPlacedKey(null);
      setNodeDrawer(key);
    },
    [setEdgeDrawer, setPlacedKey, setNodeDrawer]
  );
  const onEdgeOpen = useCallback(
    (index: number) => {
      setNodeDrawer(null);
      setPlacedKey(null);
      setEdgeDrawer(index);
    },
    [setNodeDrawer, setPlacedKey, setEdgeDrawer]
  );
  const onNodeMove = useCallback(
    (key: string, x: number, y: number) => {
      setPositions(p => ({ ...p, [key]: { x, y } }));
    },
    [setPositions]
  );
  const onPaneClick = useCallback(() => {
    closeAll();
  }, [closeAll]);

  return { onNodeOpen, onEdgeOpen, onNodeMove, onPaneClick };
}
