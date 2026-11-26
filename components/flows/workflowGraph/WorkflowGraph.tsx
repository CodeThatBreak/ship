'use client';
import { useMemo } from 'react';
import type { Node } from '@/types/flow';
import { useGraphDef } from '../hooks/useGraphDef';
import { GraphEdges, type NodePosition } from './GraphEdges';
import { GraphStatusChips } from './GraphStatusChips';
import WorkflowGraphSkeleton, { GRAPH_SKELETON_HEIGHT } from './WorkflowGraphSkeleton';
import { layout, H, W } from './graphLayout';
import { WorkflowNodeCard } from './NodeCard';
import { GRAPH_SURFACE_STYLE } from './graphSurface';
import { useGraphWidth } from './useGraphWidth';

// icon resolution lives here (the template builder reuses the same set)
export { ICONS } from './icons';

/**
 * The flow's execution graph (§2.2 container): dagre layout + the presentational
 * layers — edge SVG (`GraphEdges`), node cards (`WorkflowNodeCard`) and the
 * graph-definition request's status chips.
 */
export default function WorkflowGraph({
  nodes,
  flowId,
  selected,
  onSelect,
  runningKeys,
}: {
  nodes: Node[];
  flowId?: string;
  selected: string;
  onSelect: (k: string) => void;
  /** running node keys, derived from the flow payload's node statuses — a
   *  set because several nodes can be running at once */
  runningKeys: Set<string>;
}) {
  const graphQuery = useGraphDef(flowId ?? '');
  const graphDef = graphQuery.data;
  const keys = useMemo(() => nodes.map((n) => n.nodeKey), [nodes]);
  const graphReady = !graphQuery.isPending && !graphQuery.isPlaceholderData;
  const { ref: surfaceRef, width: surfaceWidth } = useGraphWidth<HTMLDivElement>(
    keys.length > 0 && graphReady,
  );
  const edges = useMemo(() => graphDef?.edges ?? [], [graphDef?.edges]);
  const layoutSignature = useMemo(
    () =>
      keys.length === 0
        ? ''
        : `${keys.join('\0')}\n${edges.map(([a, b, label]) => `${a}\t${b}\t${label}`).join('\n')}`,
    [keys, edges],
  );
  const layoutGraph = useMemo(
    () => (layoutSignature ? layout(keys, edges, surfaceWidth || undefined) : null),
    [layoutSignature, keys, edges, surfaceWidth],
  );

  if (!keys.length) return null;
  // the graph def's initial load (`placeholderData: keepPreviousData` keeps
  // refetches off this path): the interim state is the fixed-height shimmer
  // band, instead of the edgeless node row that would jump when the dagre
  // layout resolves in (§2.8)
  if (graphQuery.isPending || graphQuery.isPlaceholderData) return <WorkflowGraphSkeleton />;

  const g = layoutGraph;
  if (!g) return null;
  const intrinsicWidth = Math.max(...keys.map(k => g.node(k).x)) + W / 2 + 16;
  const width = Math.max(intrinsicWidth, surfaceWidth);
  // the band never shrinks below the height the skeleton reserved while
  // pending — a smaller dagre layout (single-row graphs come out under the
  // fixed skeleton height) would otherwise collapse the band on resolve and
  // shift the content below it up (§2.8)
  const height = Math.max(
    Math.max(...keys.map(k => g.node(k).y)) + H / 2 + 12,
    GRAPH_SKELETON_HEIGHT,
  );
  const positions = new Map(keys.map(k => [k, { x: g.node(k).x, y: g.node(k).y } satisfies NodePosition]));
  const meta = graphDef?.meta ?? {};

  return (
    <div
      ref={surfaceRef}
      className="relative w-full rounded-xl"
      style={{ minWidth: width, height, ...GRAPH_SURFACE_STYLE }}
    >
      <GraphEdges
        nodes={nodes}
        edges={edges}
        edgeSpecs={graphDef?.edgeSpecs}
        positions={positions}
        width={width}
        height={height}
      />
      {nodes.map(n => (
        <WorkflowNodeCard
          key={n.nodeKey}
          node={n}
          meta={meta}
          position={positions.get(n.nodeKey) ?? { x: 0, y: 0 }}
          selected={selected === n.nodeKey}
          running={runningKeys.has(n.nodeKey)}
          onSelect={onSelect}
        />
      ))}
      <GraphStatusChips
        isError={graphQuery.isError}
        onRetry={() => void graphQuery.refetch()}
      />
    </div>
  );
}
