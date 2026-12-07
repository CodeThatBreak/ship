/**
 * Pure auto-layout helpers for the builder canvas: dagre over the draft graph
 * is the fallback for nodes without saved positions, and "Tidy layout" runs
 * the same pass on demand. Client-safe (pure functions, no lib imports).
 */
import dagre from '@dagrejs/dagre';
import type { EditorNode, EditorEdge } from './types';
import type { CanvasPosition } from './draft';

export { type CanvasPosition } from './draft';

const LAYOUT_W = 190,
  LAYOUT_H = 68;

/** Room between ranks for the edge label chips (they are ~160px wide). */
export const LAYOUT_RANKSEP = 180;

/** Dagre auto-layout over the draft graph (left-to-right). */
export function dagreLayout(
  nodes: Pick<EditorNode, 'key'>[],
  edges: Pick<EditorEdge, 'from' | 'to'>[]
): Record<string, CanvasPosition> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: 'LR',
    nodesep: 46,
    ranksep: LAYOUT_RANKSEP,
    marginx: 40,
    marginy: 40,
  });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.key, { width: LAYOUT_W, height: LAYOUT_H });
  for (const e of edges) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out: Record<string, CanvasPosition> = {};
  for (const n of nodes) {
    const p = g.node(n.key);
    out[n.key] = { x: p.x, y: p.y };
  }
  return out;
}

/**
 * The editor's initial positions: saved positions win; auto-layout only fills
 * the gaps (and centers anything new).
 */
export function initialPositions(
  nodes: EditorNode[],
  edges: EditorEdge[],
  saved: Record<string, CanvasPosition>
): Record<string, CanvasPosition> {
  const auto = dagreLayout(nodes, edges);
  return Object.fromEntries(nodes.map(n => [n.key, saved[n.key] ?? auto[n.key]]));
}

// ── edge label placement ───────────────────────────────────────────────────

/** Nominal card box until React Flow measures the real node. */
const NODE_BOX = { width: LAYOUT_W, height: LAYOUT_H } as const;
/** The condition chip's box (BuilderEdgeView's h-5 / max-w-[160px] pill). */
const CHIP_BOX = { width: 160, height: 20 } as const;
const CHIP_SAMPLES = 24;
/** Vertical fan-out between chips that share a source node. */
const CHIP_STACK_GAP = CHIP_BOX.height + 6;

type Rect = { x: number; y: number; width: number; height: number };
type NodeBox = { width: number; height: number };

/** Empty space between the chip centered at (px, py) and a node rect (0 when they touch). */
function chipClearance(px: number, py: number, rect: Rect): number {
  const halfW = CHIP_BOX.width / 2;
  const halfH = CHIP_BOX.height / 2;
  const dx = Math.max(rect.x - (px + halfW), 0, px - halfW - (rect.x + rect.width));
  const dy = Math.max(rect.y - (py + halfH), 0, py - halfH - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

/**
 * Where each edge's label chip should sit: the clearest point along the
 * source→target line, so a chip on a long (rank-skipping) edge lands in a gap
 * instead of on top of the node card in between. Chips sharing a source are
 * fanned vertically so they never stack on each other.
 *
 * Keyed by edge index (the draft edge order BuilderEdgeView already addresses
 * edges by). Edges whose endpoints have no position are skipped.
 */
export function edgeLabelPositions(
  nodes: Pick<EditorNode, 'key'>[],
  edges: Pick<EditorEdge, 'from' | 'to'>[],
  positions: Record<string, CanvasPosition>,
  sizes: Record<string, NodeBox> = {}
): Record<number, CanvasPosition> {
  const rects: Rect[] = [];
  for (const node of nodes) {
    const position = positions[node.key];
    if (!position) continue;
    const size = sizes[node.key] ?? NODE_BOX;
    rects.push({ x: position.x, y: position.y, width: size.width, height: size.height });
  }

  const out: Record<number, CanvasPosition> = {};
  const seenPerSource = new Map<string, number>();
  edges.forEach((edge, index) => {
    const from = positions[edge.from];
    const to = positions[edge.to];
    if (!from || !to) return;
    const fromSize = sizes[edge.from] ?? NODE_BOX;
    const toSize = sizes[edge.to] ?? NODE_BOX;
    // handle anchors: source right-middle → target left-middle
    const ax = from.x + fromSize.width;
    const ay = from.y + fromSize.height / 2;
    const bx = to.x;
    const by = to.y + toSize.height / 2;

    let best = { x: (ax + bx) / 2, y: (ay + by) / 2 };
    let bestScore = -Infinity;
    for (let sample = 0; sample <= CHIP_SAMPLES; sample++) {
      // keep off the handles themselves
      const t = 0.1 + (0.8 * sample) / CHIP_SAMPLES;
      const px = ax + (bx - ax) * t;
      const py = ay + (by - ay) * t;
      const gap = rects.length ? Math.min(...rects.map(rect => chipClearance(px, py, rect))) : Infinity;
      // cap the clearance reward so ties fall back to the middle of the edge
      const score = Math.min(gap, 40) - Math.abs(t - 0.5) * 6;
      if (score > bestScore) {
        bestScore = score;
        best = { x: px, y: py };
      }
    }

    const sibling = seenPerSource.get(edge.from) ?? 0;
    seenPerSource.set(edge.from, sibling + 1);
    out[index] = { x: best.x, y: best.y + sibling * CHIP_STACK_GAP };
  });
  return out;
}
