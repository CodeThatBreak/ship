import dagre from "@dagrejs/dagre";
import { FLOW_STATUS } from "@/constants/flow";

/** Compact card dimensions (px) — dagre lays out with them, the cards render at them. */
export const W = 148;
export const H = 60;

/** Border, text, accent and edge colors per run state. */
export type GraphStatusStyle = {
  border: string;
  text: string;
  bar: string;
  icon: string;
  edge: string;
  dashed: boolean;
};

export const STATUS: Record<string, GraphStatusStyle> = {
  [FLOW_STATUS.RUNNING]: {
    border: "border-info/50",
    text: "text-info",
    bar: "bg-info",
    icon: "bg-info/10",
    edge: "stroke-info/70",
    dashed: false,
  },
  [FLOW_STATUS.AWAITING_APPROVAL]: {
    border: "border-warning/50",
    text: "text-warning",
    bar: "bg-warning",
    icon: "bg-warning/10",
    edge: "stroke-warning/70",
    dashed: false,
  },
  [FLOW_STATUS.APPROVED]: {
    border: "border-success/40",
    text: "text-success",
    bar: "bg-success",
    icon: "bg-success/10",
    edge: "stroke-success/70",
    dashed: false,
  },
  [FLOW_STATUS.DONE]: {
    border: "border-success/40",
    text: "text-success",
    bar: "bg-success",
    icon: "bg-success/10",
    edge: "stroke-success/70",
    dashed: false,
  },
  [FLOW_STATUS.FAILED]: {
    border: "border-destructive/50",
    text: "text-destructive",
    bar: "bg-destructive",
    icon: "bg-destructive/10",
    edge: "stroke-destructive/70",
    dashed: false,
  },
  [FLOW_STATUS.WAITING]: {
    border: "border-border",
    text: "text-muted-foreground",
    bar: "bg-muted-foreground",
    icon: "bg-muted/50",
    edge: "stroke-border",
    dashed: true,
  },
  [FLOW_STATUS.SKIPPED]: {
    border: "border-border",
    text: "text-muted-foreground",
    bar: "bg-muted-foreground",
    icon: "bg-muted/50",
    edge: "stroke-border",
    dashed: true,
  },
  [FLOW_STATUS.PENDING]: {
    border: "border-border",
    text: "text-muted-foreground",
    bar: "bg-border",
    icon: "bg-muted/50",
    edge: "stroke-border",
    dashed: true,
  },
};

const GRAPH_LAYOUT = {
  rankdir: "LR",
  nodesep: 22,
  ranksep: 48,
  marginx: 14,
  marginy: 12,
} as const;

const SURFACE_EDGE_PADDING = 16;

/** Left-to-right dagre layout, expanding rank spacing to fill available width. */
export function layout(
  keys: string[],
  edges: [string, string, string][],
  availableWidth?: number,
) {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ ...GRAPH_LAYOUT });
  graph.setDefaultEdgeLabel(() => ({}));
  const keySet = new Set(keys);
  keys.forEach((key) => graph.setNode(key, { width: W, height: H }));
  edges.forEach(([from, to]) => {
    if (keySet.has(from) && keySet.has(to)) graph.setEdge(from, to);
  });
  dagre.layout(graph);

  if (availableWidth && availableWidth > 0 && keys.length > 0) {
    const currentWidth = widthOfGraph(graph, keys);
    if (availableWidth > currentWidth) {
      const maxRank = Math.max(...keys.map((key) => graph.node(key).rank ?? 0));
      if (maxRank === 0) {
        const left = Math.min(...keys.map((key) => graph.node(key).x - W / 2));
        const right = Math.max(...keys.map((key) => graph.node(key).x + W / 2));
        const offset = (availableWidth - (right - left)) / 2 - left;
        for (const key of keys) {
          const node = graph.node(key);
          graph.setNode(key, { ...node, x: node.x + offset });
        }
      } else {
        graph.setGraph({ ...GRAPH_LAYOUT, ranksep: GRAPH_LAYOUT.ranksep + 1 });
        dagre.layout(graph);
        const widthDelta = widthOfGraph(graph, keys) - currentWidth;
        if (widthDelta > 0) {
          const expandedRanksep =
            GRAPH_LAYOUT.ranksep + (availableWidth - currentWidth) / widthDelta;
          graph.setGraph({ ...GRAPH_LAYOUT, ranksep: expandedRanksep });
          dagre.layout(graph);
        }
      }
    }
  }

  return graph;
}

type GraphWithNodes = {
  node: (key: string) => { x: number };
};

function widthOfGraph(graph: GraphWithNodes, keys: string[]): number {
  return (
    Math.max(...keys.map((key) => graph.node(key).x)) +
    W / 2 +
    SURFACE_EDGE_PADDING
  );
}

export function statusLabel(status: string, running: boolean) {
  if (running) return "running";
  return status.replace(/_/g, " ");
}
