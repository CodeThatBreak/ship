"use client";

import { useMemo } from "react";
import type { Node } from "@/types/flow";
import type { GraphDef } from "../hooks/useGraphDef";
import { isTerminalFlowStatus } from "@/constants/flow";
import { NODE_KIND } from "@/constants/nodeKind";
import { H, STATUS, W } from "./graphLayout";

export type NodePosition = { x: number; y: number };
export type EdgeSpec = NonNullable<NonNullable<GraphDef["edgeSpecs"]>[number]>;

/** SVG connectors for the original DAG, toned by the destination step. */
export function GraphEdges({
  nodes,
  edges,
  edgeSpecs,
  positions,
  width,
  height,
}: {
  nodes: Node[];
  edges: GraphDef["edges"];
  edgeSpecs?: GraphDef["edgeSpecs"];
  positions: Map<string, NodePosition>;
  width: number;
  height: number;
}) {
  const byKey = new Map(nodes.map((node) => [node.nodeKey, node]));
  const takenEdges = new Set<string>();
  for (const edge of edgeSpecs ?? []) {
    if (!edge.label) continue;
    const source = byKey.get(edge.from);
    if (source?.kind !== NODE_KIND.DECISION || !isTerminalFlowStatus(source.status)) continue;
    const chosen = source.output?.chosen;
    if (Array.isArray(chosen) && chosen.includes(edge.label)) {
      takenEdges.add(`${edge.from}>${edge.to}:${edge.label}`);
    }
  }

  const specByPair = useMemo(() => {
    const map = new Map<string, EdgeSpec>();
    for (const edge of edgeSpecs ?? []) {
      const pair = `${edge.from}>${edge.to}`;
      if (!map.has(pair)) map.set(pair, edge);
    }
    return map;
  }, [edgeSpecs]);

  return (
    <svg width={width} height={height} className="absolute inset-0 overflow-visible">
      <defs>
        <marker
          id="arr"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" className="fill-border" />
        </marker>
        <marker
          id="arr-taken"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" className="fill-success" />
        </marker>
      </defs>

      {edges.map(([from, to]) => {
        const fromPosition = positions.get(from);
        const toPosition = positions.get(to);
        const target = byKey.get(to);
        if (!fromPosition || !toPosition || !target) return null;
        const spec = specByPair.get(`${from}>${to}`);
        const taken =
          spec?.label != null && takenEdges.has(`${from}>${to}:${spec.label}`);
        const targetStyle = STATUS[target.status] ?? STATUS.pending;
        const highlighted = taken || isTerminalFlowStatus(target.status);

        return (
          <EdgePath
            key={`${from}-${to}`}
            from={fromPosition}
            to={toPosition}
            height={height}
            edgeClass={taken ? "stroke-success" : targetStyle.edge}
            dashed={spec?.kind === "loop" || targetStyle.dashed}
            highlighted={highlighted}
          />
        );
      })}

      {edges.map(([from, to]) => {
        const spec = specByPair.get(`${from}>${to}`);
        if (!spec?.label) return null;
        const fromPosition = positions.get(from);
        const toPosition = positions.get(to);
        if (!fromPosition || !toPosition) return null;
        const back = toPosition.x < fromPosition.x;
        const middleX = (fromPosition.x + toPosition.x) / 2;
        const middleY = back ? height - 4 : (fromPosition.y + toPosition.y) / 2;
        const taken = takenEdges.has(`${from}>${to}:${spec.label}`);

        return (
          <text
            key={`label-${from}-${to}`}
            x={middleX}
            y={middleY - 6}
            textAnchor="middle"
            className={taken ? "fill-success" : "fill-muted-foreground"}
            fontSize="9.5"
            fontFamily="inherit"
          >
            {spec.label}
          </text>
        );
      })}
    </svg>
  );
}

function EdgePath({
  from,
  to,
  height,
  edgeClass,
  dashed,
  highlighted,
}: {
  from: NodePosition;
  to: NodePosition;
  height: number;
  edgeClass: string;
  dashed: boolean;
  highlighted: boolean;
}) {
  const back = to.x < from.x;
  const x1 = back ? from.x : from.x + W / 2;
  const y1 = back ? from.y + H / 2 : from.y;
  const x2 = back ? to.x : to.x - W / 2;
  const y2 = back ? to.y + H / 2 : to.y;
  const controlY = back ? height - 4 : (y1 + y2) / 2;

  return (
    <path
      d={`M ${x1} ${y1} C ${(x1 + x2) / 2} ${back ? controlY : y1}, ${(x1 + x2) / 2} ${back ? controlY : y2}, ${x2} ${y2}`}
      fill="none"
      className={edgeClass}
      strokeWidth={highlighted ? 1.75 : 1.25}
      strokeLinecap="round"
      strokeDasharray={dashed ? "4 5" : undefined}
      markerEnd={highlighted ? "url(#arr-taken)" : "url(#arr)"}
    />
  );
}
