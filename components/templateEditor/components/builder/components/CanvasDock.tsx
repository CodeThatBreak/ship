'use client';
/**
 * The canvas's bottom-center control dock: structural undo/redo, zoom, fit
 * view, minimap toggle and tidy layout. Replaces React Flow's default Controls
 * (the canvas sits inside ReactFlowProvider, so the flow instance is available).
 */
import { LayoutGrid, Map, Maximize, Minus, Plus, Redo2, Undo2 } from 'lucide-react';
import { useReactFlow, useStore } from '@xyflow/react';
import { Separator } from '../../../../ui/separator';
import { DockButton } from './DockButton';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_ANIMATION } from '../constants/canvasTuning';

export interface CanvasDockProps {
  readonly: boolean;
  showMiniMap: boolean;
  onToggleMiniMap: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onTidyLayout?: () => void;
}

export function CanvasDock({
  readonly,
  showMiniMap,
  onToggleMiniMap,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onTidyLayout,
}: CanvasDockProps) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const zoom = useStore(s => s.transform[2]);

  return (
    <div className="flex items-center gap-0.5 rounded-xl border border-border/70 bg-card/85 p-1 shadow-panel backdrop-blur-md">
      {!readonly && onUndo && onRedo && (
        <>
          <DockButton label="Undo (⌘Z)" onClick={onUndo} disabled={!canUndo}>
            <Undo2 size={14} />
          </DockButton>
          <DockButton label="Redo (⇧⌘Z)" onClick={onRedo} disabled={!canRedo}>
            <Redo2 size={14} />
          </DockButton>
          <Separator orientation="vertical" className="mx-0.5 h-5 self-center" />
        </>
      )}
      <DockButton label="Zoom out" onClick={() => zoomOut(ZOOM_ANIMATION)} disabled={zoom <= MIN_ZOOM}>
        <Minus size={14} />
      </DockButton>
      <span
        className="w-11 select-none text-center text-[11px] font-medium tabular-nums text-muted-foreground"
        title="Current zoom"
      >
        {Math.round(zoom * 100)}%
      </span>
      <DockButton label="Zoom in" onClick={() => zoomIn(ZOOM_ANIMATION)} disabled={zoom >= MAX_ZOOM}>
        <Plus size={14} />
      </DockButton>
      <Separator orientation="vertical" className="mx-0.5 h-5 self-center" />
      <DockButton label="Fit view" onClick={fitView}>
        <Maximize size={14} />
      </DockButton>
      <DockButton
        label={showMiniMap ? 'Hide minimap' : 'Show minimap'}
        onClick={onToggleMiniMap}
        active={showMiniMap}
      >
        <Map size={14} />
      </DockButton>
      {!readonly && onTidyLayout && (
        <>
          <Separator orientation="vertical" className="mx-0.5 h-5 self-center" />
          <DockButton label="Tidy layout — auto-arrange left to right" onClick={onTidyLayout}>
            <LayoutGrid size={14} />
          </DockButton>
        </>
      )}
    </div>
  );
}
