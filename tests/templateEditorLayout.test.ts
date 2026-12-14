import { describe, expect, it } from 'vitest';
import { LOOP_EDGE_KIND } from '@/components/templateEditor/constants/edgeKindOptions';
import {
  dagreLayout,
  edgeLabelPositions,
  LAYOUT_H,
  LAYOUT_NODESEP,
  LOOP_ROUTE_GAP,
  loopEdgeRoutes,
  type CanvasPosition,
} from '@/components/templateEditor/layout';
import { toFlowEdges } from '@/components/templateEditor/components/builder/utils/flowElements';
import type { EditorEdge } from '@/components/templateEditor/types';

const BRANCH_CLEARANCE = LAYOUT_H / 2 + LAYOUT_NODESEP;
const COLUMN_SEPARATION = LAYOUT_H + LAYOUT_NODESEP;

const nodesOf = (...keys: string[]): { key: string }[] => keys.map(key => ({ key }));

const edge = (from: string, to: string, kind: string = 'next'): Pick<EditorEdge, 'from' | 'to' | 'kind'> => ({
  from,
  to,
  kind,
});

const yOf = (positions: Record<string, CanvasPosition>, key: string): number => positions[key].y;

describe('template editor dagre layout', () => {
  it('keeps a straight chain on one row, loop-back edge included', () => {
    const positions = dagreLayout(nodesOf('plan', 'build', 'pipeline', 'review', 'resolve'), [
      edge('plan', 'build'),
      edge('build', 'pipeline'),
      edge('pipeline', 'review'),
      edge('review', 'resolve'),
      edge('resolve', 'pipeline', LOOP_EDGE_KIND),
    ]);

    const ys = ['plan', 'build', 'pipeline', 'review', 'resolve'].map(k => yOf(positions, k));
    expect(new Set(ys).size).toBe(1);
    expect(positions.build.x).toBeGreaterThan(positions.plan.x);
    expect(positions.resolve.x).toBeGreaterThan(positions.review.x);
  });

  it('separates parallel diamond arms by a full card-plus-gap', () => {
    const positions = dagreLayout(nodesOf('a', 'b', 'c', 'd'), [
      edge('a', 'b'),
      edge('a', 'c'),
      edge('b', 'd'),
      edge('c', 'd'),
    ]);

    expect(Math.abs(yOf(positions, 'b') - yOf(positions, 'c'))).toBeGreaterThanOrEqual(COLUMN_SEPARATION);
    expect(yOf(positions, 'b')).not.toBe(yOf(positions, 'a'));
  });

  it('drops a bypassed branch node a full lane off the straight edge (a11y fixer)', () => {
    const positions = dagreLayout(
      nodesOf('a11y_fix', 'coverage_gate', 'fix_coverage', 'pipeline', 'review', 'resolve'),
      [
        edge('a11y_fix', 'coverage_gate'),
        edge('coverage_gate', 'fix_coverage'),
        edge('coverage_gate', 'pipeline'),
        edge('fix_coverage', 'pipeline'),
        edge('pipeline', 'review'),
        edge('review', 'resolve'),
        edge('resolve', 'pipeline', LOOP_EDGE_KIND),
      ]
    );

    const axisY = yOf(positions, 'pipeline');
    expect(yOf(positions, 'coverage_gate')).toBe(axisY);
    expect(yOf(positions, 'fix_coverage') - axisY).toBeGreaterThanOrEqual(BRANCH_CLEARANCE);
    expect(yOf(positions, 'review')).toBe(axisY);
    expect(yOf(positions, 'resolve')).toBe(axisY);
  });

  it('puts every node of a longer bypassed chain on the same branch lane', () => {
    const positions = dagreLayout(nodesOf('a', 'b', 'c', 'd'), [
      edge('a', 'b'),
      edge('b', 'c'),
      edge('c', 'd'),
      edge('a', 'd'),
    ]);

    const axisY = yOf(positions, 'a');
    expect(yOf(positions, 'd')).toBe(axisY);
    expect(yOf(positions, 'b') - axisY).toBeGreaterThanOrEqual(BRANCH_CLEARANCE);
    expect(yOf(positions, 'c')).toBe(yOf(positions, 'b'));
  });

  it('keeps both arms of a bypassed diamond on opposite sides of the axis', () => {
    const positions = dagreLayout(nodesOf('a', 'b', 'c', 'd'), [
      edge('a', 'b'),
      edge('a', 'c'),
      edge('b', 'd'),
      edge('c', 'd'),
      edge('a', 'd'),
    ]);

    const axisY = yOf(positions, 'a');
    const bOffset = yOf(positions, 'b') - axisY;
    const cOffset = yOf(positions, 'c') - axisY;
    expect(Math.abs(bOffset)).toBeGreaterThanOrEqual(BRANCH_CLEARANCE);
    expect(Math.abs(cOffset)).toBeGreaterThanOrEqual(BRANCH_CLEARANCE);
    expect(bOffset * cOffset).toBeLessThan(0);
  });

  it('never overlaps cards that share a rank column after a branch push', () => {
    const positions = dagreLayout(nodesOf('a11y_fix', 'coverage_gate', 'fix_coverage', 'pipeline', 'other'), [
      edge('a11y_fix', 'coverage_gate'),
      edge('coverage_gate', 'fix_coverage'),
      edge('coverage_gate', 'pipeline'),
      edge('fix_coverage', 'pipeline'),
      edge('a11y_fix', 'other'),
      edge('other', 'pipeline'),
    ]);

    expect(positions.fix_coverage.x).toBe(positions.other.x);
    expect(Math.abs(yOf(positions, 'fix_coverage') - yOf(positions, 'other'))).toBeGreaterThanOrEqual(
      COLUMN_SEPARATION
    );
  });
});

const A11Y_KEYS = ['a11y_fix', 'coverage_gate', 'fix_coverage', 'pipeline', 'review', 'resolve'] as const;

const a11yEdges = (loopTo: string): Pick<EditorEdge, 'from' | 'to' | 'kind'>[] => [
  edge('a11y_fix', 'coverage_gate'),
  edge('coverage_gate', 'fix_coverage'),
  edge('coverage_gate', 'pipeline'),
  edge('fix_coverage', 'pipeline'),
  edge('pipeline', 'review'),
  edge('review', 'resolve'),
  edge('resolve', loopTo, LOOP_EDGE_KIND),
];

describe('loopEdgeRoutes', () => {
  it('routes the resolve→pipeline loop underneath the cards in its span', () => {
    const edges = a11yEdges('pipeline');
    const positions = dagreLayout(nodesOf(...A11Y_KEYS), edges);
    const routes = loopEdgeRoutes(nodesOf(...A11Y_KEYS), edges, positions);

    expect(routes[0]).toBeUndefined();
    const route = routes[6];
    expect(route).toBeDefined();
    // bottom run clears the deepest card in the pipeline..resolve span
    expect(route.dipY).toBeGreaterThanOrEqual(yOf(positions, 'review') + LAYOUT_H + LOOP_ROUTE_GAP);
    expect(route.midX).toBeGreaterThan(positions.pipeline.x);
    expect(route.midX).toBeLessThan(positions.resolve.x);
    // the path dips to the bottom run and comes back up to handle height
    const ys = [...route.path.matchAll(/-?\d+(?:\.\d+)?/g)].map(m => Number(m[0]));
    expect(Math.max(...ys.filter((_, i) => i % 2 === 1))).toBeCloseTo(route.dipY, 1);
    expect(route.path.startsWith('M ')).toBe(true);
  });

  it('passes under a branch lane hanging below the main row when the span covers it', () => {
    const edges = a11yEdges('coverage_gate');
    const positions = dagreLayout(nodesOf(...A11Y_KEYS), edges);
    const routes = loopEdgeRoutes(nodesOf(...A11Y_KEYS), edges, positions);

    // fix_coverage hangs a lane below the axis and lies inside the span
    expect(routes[6].dipY).toBeGreaterThanOrEqual(yOf(positions, 'fix_coverage') + LAYOUT_H + LOOP_ROUTE_GAP);
  });

  it('fans stacked loop-backs to the same target further down', () => {
    const edges = [...a11yEdges('pipeline'), edge('review', 'pipeline', LOOP_EDGE_KIND)];
    const positions = dagreLayout(nodesOf(...A11Y_KEYS), edges);
    const routes = loopEdgeRoutes(nodesOf(...A11Y_KEYS), edges, positions);

    expect(routes[7]).toBeDefined();
    expect(routes[7].dipY).toBeGreaterThan(routes[6].dipY);
  });

  it('leaves forward loops on the plain bezier (no route)', () => {
    const edges = [edge('a', 'b', LOOP_EDGE_KIND)];
    const positions: Record<string, CanvasPosition> = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } };

    expect(loopEdgeRoutes(nodesOf('a', 'b'), edges, positions)).toEqual({});
  });

  it("puts a routed loop's chip midway along its bottom run", () => {
    const edges = a11yEdges('pipeline');
    const positions = dagreLayout(nodesOf(...A11Y_KEYS), edges);
    const routes = loopEdgeRoutes(nodesOf(...A11Y_KEYS), edges, positions);

    const labels = edgeLabelPositions(nodesOf(...A11Y_KEYS), edges, positions);
    expect(labels[6]).toEqual({ x: routes[6].midX, y: routes[6].dipY });
  });
});

describe('toFlowEdges loop routing', () => {
  it('carries the precomputed loop path onto the flow edge data', () => {
    const fullEdge = (from: string, to: string, kind: string): EditorEdge => ({
      from,
      to,
      kind,
      label: null,
      condition: null,
    });
    const flowEdges = toFlowEdges({
      edges: [fullEdge('pipeline', 'review', 'next'), fullEdge('resolve', 'pipeline', LOOP_EDGE_KIND)],
      selectedEdgeIndex: null,
      readonly: false,
      edgePaths: { 1: 'M 10 10 L 20 20' },
      onEdgeOpen: () => {},
    });

    expect(flowEdges[0].data?.path).toBeUndefined();
    expect(flowEdges[1].data?.path).toBe('M 10 10 L 20 20');
  });
});
