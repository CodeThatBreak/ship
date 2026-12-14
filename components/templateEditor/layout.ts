/**
 * Pure auto-layout helpers for the builder canvas: dagre over the draft graph
 * is the fallback for nodes without saved positions, and "Tidy layout" runs
 * the same pass on demand. Client-safe (pure functions, no lib imports).
 *
 * Two dagre quirks are corrected after its pass (see `dagreLayout`): loop-back
 * edges are excluded up front (their dummy nodes drag unrelated ranks off-axis
 * — the straight SDLC chain dipped at Review purely because of its
 * resolve→pipeline loop), and a node sitting on a path that a direct edge
 * bypasses (coverage → pipeline straight over coverage → fix → pipeline) is
 * pushed a full lane off that edge's axis instead of being centered on it.
 * Loop-back edges then get their own route underneath every card in their
 * span (`loopEdgeRoutes`), so the return path stays visible instead of
 * running straight behind the middle cards.
 */
import dagre from '@dagrejs/dagre';
import { LOOP_EDGE_KIND } from './constants/edgeKindOptions';
import type { EditorNode, EditorEdge } from './types';
import type { CanvasPosition } from './draft';

export { type CanvasPosition } from './draft';

const LAYOUT_W = 190;
export const LAYOUT_H = 68;

/** Vertical gap between cards sharing a rank — kept wide so parallel
 *  branches don't read as one flat line. */
export const LAYOUT_NODESEP = 84;

/** Room between ranks for the edge label chips (they are ~160px wide). */
export const LAYOUT_RANKSEP = 180;

/** Center-to-axis distance for a bypassed branch node: its card edge clears
 *  the straight bypass edge by a full nodesep gap. */
const BRANCH_AXIS_CLEARANCE = LAYOUT_H / 2 + LAYOUT_NODESEP;
/** Min center-to-center distance for cards sharing a rank column. */
const COLUMN_SEPARATION = LAYOUT_H + LAYOUT_NODESEP;
/** "On the axis" tolerance (px) when picking a branch node's side. */
const ON_AXIS_EPSILON = 1;

type LayoutEdge = Pick<EditorEdge, 'from' | 'to'>;

/** The edges dagre ranks by: loop-backs span right-to-left, unknown endpoints
 *  and parallel duplicates carry no layout information. */
const layoutEdgesOf = (
  nodes: Pick<EditorNode, 'key'>[],
  edges: Pick<EditorEdge, 'from' | 'to' | 'kind'>[]
): LayoutEdge[] => {
  const keys = new Set(nodes.map(n => n.key));
  const seen = new Set<string>();
  const out: LayoutEdge[] = [];
  for (const e of edges) {
    if (e.kind === LOOP_EDGE_KIND) continue;
    if (!keys.has(e.from) || !keys.has(e.to)) continue;
    const id = `${e.from}\0${e.to}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ from: e.from, to: e.to });
  }
  return out;
};

const reachableFrom = (start: string, adjacency: ReadonlyMap<string, readonly string[]>): ReadonlySet<string> => {
  const seen = new Set([start]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const nexts = adjacency.get(queue[i]);
    if (!nexts) continue;
    for (const next of nexts) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
};

/** Which side of its bypass axis a branch node belongs on: dagre's own side
 *  wins; an exactly-on-axis node goes opposite its rank-column mates, else
 *  below the axis. */
const branchDirection = (
  offset: number,
  mates: readonly string[],
  positions: Record<string, CanvasPosition>,
  axisY: number
): 1 | -1 => {
  if (offset < -ON_AXIS_EPSILON) return -1;
  if (offset > ON_AXIS_EPSILON) return 1;
  const hasBelow = mates.some(k => positions[k].y > axisY + ON_AXIS_EPSILON);
  const hasAbove = mates.some(k => positions[k].y < axisY - ON_AXIS_EPSILON);
  return hasBelow && !hasAbove ? -1 : 1;
};

/**
 * Push every node that lies on a path a direct edge bypasses a full lane off
 * that edge's axis (interpolated between its endpoints). A bypassed node that
 * is alone in its rank gets centered on the axis by dagre, so the straight
 * edge grazes its card and the branch reads flat; nodes already a lane clear
 * (e.g. one arm of a parallel diamond) keep dagre's position.
 */
const pushBypassedBranches = (
  nodes: Pick<EditorNode, 'key'>[],
  edges: LayoutEdge[],
  positions: Record<string, CanvasPosition>
): Record<string, CanvasPosition> => {
  const forward = new Map<string, string[]>(nodes.map(n => [n.key, []]));
  const backward = new Map<string, string[]>(nodes.map(n => [n.key, []]));
  for (const e of edges) {
    forward.get(e.from)?.push(e.to);
    backward.get(e.to)?.push(e.from);
  }
  const byColumn = new Map<number, string[]>();
  for (const n of nodes) {
    const column = byColumn.get(positions[n.key].x) ?? [];
    column.push(n.key);
    byColumn.set(positions[n.key].x, column);
  }

  const candidates = new Map<string, { below?: number; above?: number }>();
  for (const e of edges) {
    const from = positions[e.from];
    const to = positions[e.to];
    const reachFrom = reachableFrom(e.from, forward);
    const reachTo = reachableFrom(e.to, backward);
    for (const n of nodes) {
      if (n.key === e.from || n.key === e.to) continue;
      if (!reachFrom.has(n.key) || !reachTo.has(n.key)) continue;
      const node = positions[n.key];
      const axisY =
        to.x === from.x ? (from.y + to.y) / 2 : from.y + ((to.y - from.y) * (node.x - from.x)) / (to.x - from.x);
      const offset = node.y - axisY;
      if (Math.abs(offset) >= BRANCH_AXIS_CLEARANCE) continue;
      const mates = (byColumn.get(node.x) ?? []).filter(k => k !== n.key);
      const direction = branchDirection(offset, mates, positions, axisY);
      const candidateY = axisY + direction * BRANCH_AXIS_CLEARANCE;
      const entry = candidates.get(n.key) ?? {};
      if (direction > 0) {
        entry.below = entry.below === undefined ? candidateY : Math.max(entry.below, candidateY);
      } else {
        entry.above = entry.above === undefined ? candidateY : Math.min(entry.above, candidateY);
      }
      candidates.set(n.key, entry);
    }
  }

  const out = { ...positions };
  for (const [key, entry] of candidates) {
    const originalY = positions[key].y;
    let y: number;
    if (entry.below !== undefined && entry.above !== undefined) {
      y = Math.abs(entry.below - originalY) >= Math.abs(entry.above - originalY) ? entry.below : entry.above;
    } else if (entry.below !== undefined) {
      y = entry.below;
    } else if (entry.above !== undefined) {
      y = entry.above;
    } else {
      continue;
    }
    out[key] = { ...positions[key], y };
  }
  return out;
};

/** Enforce a full card-plus-gap between same-column centers, sweeping
 *  top-to-bottom and only ever pushing a card further down its column. */
const spreadColumnNodes = (
  nodes: Pick<EditorNode, 'key'>[],
  positions: Record<string, CanvasPosition>
): Record<string, CanvasPosition> => {
  const columns = new Map<number, string[]>();
  for (const n of nodes) {
    const column = columns.get(positions[n.key].x) ?? [];
    column.push(n.key);
    columns.set(positions[n.key].x, column);
  }
  const out = { ...positions };
  for (const column of columns.values()) {
    column.sort((a, b) => out[a].y - out[b].y);
    for (let i = 1; i < column.length; i++) {
      const prev = out[column[i - 1]];
      const cur = out[column[i]];
      const minY = prev.y + COLUMN_SEPARATION;
      if (cur.y < minY) out[column[i]] = { ...cur, y: minY };
    }
  }
  return out;
};

/** Dagre auto-layout over the draft graph (left-to-right). */
export function dagreLayout(
  nodes: Pick<EditorNode, 'key'>[],
  edges: Pick<EditorEdge, 'from' | 'to' | 'kind'>[]
): Record<string, CanvasPosition> {
  const layoutEdges = layoutEdgesOf(nodes, edges);
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: 'LR',
    nodesep: LAYOUT_NODESEP,
    ranksep: LAYOUT_RANKSEP,
    marginx: 40,
    marginy: 40,
  });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.key, { width: LAYOUT_W, height: LAYOUT_H });
  for (const e of layoutEdges) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out: Record<string, CanvasPosition> = {};
  for (const n of nodes) {
    const p = g.node(n.key);
    out[n.key] = { x: p.x, y: p.y };
  }
  return spreadColumnNodes(nodes, pushBypassedBranches(nodes, layoutEdges, out));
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

// ── loop-back edge routing ────────────────────────────────────────────────

/** Clearance (px) between a loop route's bottom run and the deepest card it
 *  passes under. */
export const LOOP_ROUTE_GAP = 28;
/** Horizontal stub out of each handle before a loop route turns down/up. */
const LOOP_STUB = 26;
/** Reach of the rounded corner where a loop route meets its bottom run. */
const LOOP_CORNER = 30;
/** Extra dip (px) per additional loop route returning to the same target, so
 *  stacked loop-backs never share one line. */
const LOOP_FAN_GAP = 22;

export interface LoopEdgeRoute {
  /** SVG path: out of the source handle, down, the bottom run under every
   *  card in the span, and up into the target handle. */
  path: string;
  /** y of the bottom run. */
  dipY: number;
  /** x midway along the bottom run — where the edge's chip sits. */
  midX: number;
}

const formatPx = (n: number): string => `${Math.round(n * 10) / 10}`;

/** Rects of every positioned node (nominal card box until RF measures). */
const nodeRectsOf = (
  nodes: Pick<EditorNode, 'key'>[],
  positions: Record<string, CanvasPosition>,
  sizes: Record<string, NodeBox>
): Rect[] => {
  const rects: Rect[] = [];
  for (const node of nodes) {
    const position = positions[node.key];
    if (!position) continue;
    const size = sizes[node.key] ?? NODE_BOX;
    rects.push({ x: position.x, y: position.y, width: size.width, height: size.height });
  }
  return rects;
};

/** SVG path for one loop-back route (source right handle → under → target left handle). */
const loopPathOf = (ax: number, ay: number, bx: number, by: number, dipY: number): string => {
  const stub = Math.max(Math.min(LOOP_STUB, (ax - bx) / 4), 0);
  const corner = Math.min(LOOP_CORNER, stub);
  const x0 = ax + stub;
  const x1 = bx - stub;
  return [
    `M ${formatPx(ax)} ${formatPx(ay)}`,
    `C ${formatPx(x0)} ${formatPx(ay)}, ${formatPx(x0)} ${formatPx(dipY)}, ${formatPx(x0 + corner)} ${formatPx(dipY)}`,
    `L ${formatPx(x1 - corner)} ${formatPx(dipY)}`,
    `C ${formatPx(x1)} ${formatPx(dipY)}, ${formatPx(x1)} ${formatPx(by)}, ${formatPx(bx)} ${formatPx(by)}`,
  ].join(' ');
};

/**
 * Routes for backward loop edges, keyed by edge index: the straight bezier
 * would run along the main row straight behind every intermediate card, so a
 * loop-back instead drops below the deepest card in its span (endpoints
 * included), runs underneath, and comes back up into the target handle.
 * Additional loops returning to the same target fan further down. Forward
 * loops and non-loop edges get no route (the plain bezier reads fine), as do
 * loop edges whose endpoints have no position.
 */
export const loopEdgeRoutes = (
  nodes: Pick<EditorNode, 'key'>[],
  edges: Pick<EditorEdge, 'from' | 'to' | 'kind'>[],
  positions: Record<string, CanvasPosition>,
  sizes: Record<string, NodeBox> = {}
): Record<number, LoopEdgeRoute> => {
  const rects = nodeRectsOf(nodes, positions, sizes);
  const fans = new Map<string, number>();
  const out: Record<number, LoopEdgeRoute> = {};
  edges.forEach((edge, index) => {
    if (edge.kind !== LOOP_EDGE_KIND) return;
    const from = positions[edge.from];
    const to = positions[edge.to];
    if (!from || !to) return;
    const fromSize = sizes[edge.from] ?? NODE_BOX;
    const toSize = sizes[edge.to] ?? NODE_BOX;
    const ax = from.x + fromSize.width;
    const ay = from.y + fromSize.height / 2;
    const bx = to.x;
    const by = to.y + toSize.height / 2;
    if (bx >= ax) return;
    let deepestBottom = -Infinity;
    for (const rect of rects) {
      if (rect.x + rect.width > bx && rect.x < ax) {
        deepestBottom = Math.max(deepestBottom, rect.y + rect.height);
      }
    }
    if (!Number.isFinite(deepestBottom)) return;
    const fan = fans.get(edge.to) ?? 0;
    fans.set(edge.to, fan + 1);
    const dipY = deepestBottom + LOOP_ROUTE_GAP + fan * LOOP_FAN_GAP;
    out[index] = { path: loopPathOf(ax, ay, bx, by, dipY), dipY, midX: (ax + bx) / 2 };
  });
  return out;
};

/**
 * Where each edge's label chip should sit: the clearest point along the
 * source→target line, so a chip on a long (rank-skipping) edge lands in a gap
 * instead of on top of the node card in between. Chips sharing a source are
 * fanned vertically so they never stack on each other. A routed loop-back's
 * chip sits midway along its bottom run instead (loopEdgeRoutes).
 *
 * Keyed by edge index (the draft edge order BuilderEdgeView already addresses
 * edges by). Edges whose endpoints have no position are skipped.
 */
export function edgeLabelPositions(
  nodes: Pick<EditorNode, 'key'>[],
  edges: Pick<EditorEdge, 'from' | 'to' | 'kind'>[],
  positions: Record<string, CanvasPosition>,
  sizes: Record<string, NodeBox> = {}
): Record<number, CanvasPosition> {
  const rects = nodeRectsOf(nodes, positions, sizes);
  const routes = loopEdgeRoutes(nodes, edges, positions, sizes);

  const out: Record<number, CanvasPosition> = {};
  const seenPerSource = new Map<string, number>();
  edges.forEach((edge, index) => {
    const from = positions[edge.from];
    const to = positions[edge.to];
    if (!from || !to) return;
    const sibling = seenPerSource.get(edge.from) ?? 0;
    seenPerSource.set(edge.from, sibling + 1);
    const route = routes[index];
    if (route) {
      out[index] = { x: route.midX, y: route.dipY };
      return;
    }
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

    out[index] = { x: best.x, y: best.y + sibling * CHIP_STACK_GAP };
  });
  return out;
}
