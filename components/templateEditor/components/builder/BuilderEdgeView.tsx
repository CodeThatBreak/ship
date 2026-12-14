'use client';
/**
 * The flow-builder's custom edge render (split from the canvas): the bezier
 * line plus its label chip — a state-styled pill (info for the selected edge,
 * destructive when the linter flagged the condition, neutral otherwise) with
 * a leading state dot; clicking the chip opens the edge drawer. The
 * registry wiring (`edgeTypes`) lives in builder-flow.
 */
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import { cn } from '@/lib/utils';
import { LOOP_EDGE_KIND } from '../../constants/edgeKindOptions';
import type { EditorEdge } from '../../types';

export type BuilderEdgeData = {
  edge: EditorEdge;
  selected: boolean;
  /** the static linter's problem for this edge's condition (Phase 5) — the
   *  label chip renders amber (warning) with the message in its tooltip */
  problem?: string;
  /** where the chip should sit (edgeLabelPositions) — a clear gap along the
   *  edge rather than its midpoint, which can land on an intermediate card */
  labelPosition?: { x: number; y: number };
  /** precomputed loop-back route (loopEdgeRoutes) passing underneath the
   *  cards in the span — replaces the straight bezier, which would run
   *  behind the intermediate cards */
  path?: string;
  onOpen: (index: number) => void;
};

export function BuilderEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<Edge<BuilderEdgeData>>) {
  const d = data;
  const [bezierPath, midX, midY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const path = d?.path ?? bezierPath;
  const labelX = d?.labelPosition?.x ?? midX;
  const labelY = d?.labelPosition?.y ?? midY;
  const selected = d?.selected;
  const isLoop = d?.edge.kind === LOOP_EDGE_KIND;
  const chip = d?.edge.label ?? d?.edge.condition;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={cn(
          'hover:stroke-muted-foreground',
          selected ? 'stroke-info' : d?.problem ? 'stroke-warning/70' : 'stroke-border'
        )}
        style={{ strokeWidth: selected ? 2 : 1.5, strokeDasharray: isLoop ? '5 4' : undefined }}
      />
      {chip && (
        <EdgeLabelRenderer>
          <button
            type="button"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className={cn(
              'nodrag nopan absolute pointer-events-auto flex h-5 max-w-[160px] cursor-pointer items-center gap-1.5 rounded-full border pl-1.5 pr-2 text-[10px] font-medium leading-none backdrop-blur-md transition-all duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50',
              selected
                ? 'border-info/60 bg-info/15 text-info shadow-sm'
                : d?.problem
                  ? 'border-warning/60 bg-warning/15 text-warning shadow-sm'
                  : 'border-border/80 bg-popover/75 text-muted-foreground hover:border-foreground/25 hover:text-foreground hover:shadow-sm'
            )}
            onClick={e => {
              e.stopPropagation();
              d?.onOpen?.(edgeIndexOf(id));
            }}
            title={d?.problem ?? d?.edge.label ?? d?.edge.condition ?? ''}
          >
            {d?.edge.label ? (
              <span className="min-w-0 truncate">{d.edge.label}</span>
            ) : (
              <code className="min-w-0 truncate font-mono text-[9.5px]">{d?.edge.condition}</code>
            )}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/** Flow edge ids are `edge<i>` — the trailing index addresses the draft
 *  edge (the chip's drawer, and keyboard-delete routing). */
export function edgeIndexOf(id: string): number {
  return Number(id.replace(/[^0-9]/g, ''));
}
