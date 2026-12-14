'use client';
/**
 * The flow canvas body (split from the BuilderCanvas container): maps the
 * page's draft graph onto @xyflow/react nodes/edges, routes RF change events
 * back to the page (moves, keyboard deletes, connects) and hosts the
 * helpers/MiniMap and the bottom-center control dock (undo/redo, zoom, fit
 * view, minimap toggle, tidy layout — shadcn buttons; the attribution
 * watermark is hidden via proOptions). The provider wrapper lives in
 * BuilderCanvas.
 */
import { useEffect, useMemo, useState } from 'react';
import { Background, Panel, ReactFlow, type Connection } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { EditorEdge, EditorNode } from '../../types';
import { BuilderNodeView } from './BuilderNodeView';
import { BuilderEdgeView, edgeIndexOf } from './BuilderEdgeView';
import { ApiBridge } from './BuilderApiBridge';
import { canConnectTemplateEdge } from '../../utils/graphEdges';
import { CanvasDock } from './components/CanvasDock';
import { CanvasMiniMap } from './components/CanvasMiniMap';
import { NodeContextMenu, type NodeContextMenuState } from './components/NodeContextMenu';
import { useMeasuredNodes } from './hooks/useMeasuredNodes';
import { useFlowElements } from './hooks/useFlowElements';
import { useFlowChanges } from './hooks/useFlowChanges';
import { FIT_VIEW_OPTIONS, MAX_ZOOM, MIN_ZOOM } from './constants/canvasTuning';
import type { FlowEdge, FlowNode } from './utils/flowElements';
import { edgeLabelPositions, loopEdgeRoutes } from '../../layout';

export interface BuilderCanvasProps {
  nodes: EditorNode[];
  edges: EditorEdge[];
  positions: Record<string, { x: number; y: number }>;
  selectedNodeKey: string | null;
  selectedEdgeIndex: number | null;
  readonly: boolean;
  /** decision node key → branch choices — drives the labeled branch handles */
  branchChoices?: Record<string, { label: string; description?: string; condition?: string }[]>;
  /** node key → the static linter's problems (Phase 5) — error badges */
  nodeProblems?: Record<string, string[]>;
  /** edge index → the condition's problem (Phase 5) — rose chips */
  edgeProblems?: Record<number, string>;
  onNodeOpen: (key: string) => void;
  onEdgeOpen: (index: number) => void;
  onNodeMove: (key: string, x: number, y: number) => void;
  onNodeDragStop?: (key: string, x: number, y: number) => void;
  /** keyboard delete (Backspace/Delete) — the page removes the node + its
   *  edges from the draft (the Start node is protected there) */
  onNodeRemove?: (key: string) => void;
  /** keyboard delete of a selected edge — the flow edge id is `edge<i>` */
  onEdgeRemove?: (index: number) => void;
  /** sourceHandle is a decision branch label when the drag starts on one of
   *  its branch handles — the edge is created pre-labeled */
  onConnect: (from: string, to: string, branchLabel?: string | null) => void;
  onPaneClick: () => void;
  /** right-click on a node → duplicate it (Phase 6, G3 — the host copies the
   *  node with a fresh unique key; read-only canvases don't invoke it) */
  onNodeDuplicate?: (key: string) => void;
  /** "Tidy layout" (Phase 6, G2): auto-arrange the nodes (dagre over the
   *  draft graph) — an icon control in the bottom-center dock */
  onTidyLayout?: () => void;
  /** structural undo/redo (the draft's snapshot stacks) — dock controls
   *  beside the zoom controls; the header keeps its own buttons too */
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  /** registers the screen→flow helper + fitView for the page (palette placement) */
  onApi?: (api: BuilderApi) => void;
}

export interface BuilderApi {
  screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number };
  fitView: () => void;
}

const nodeTypes = { template: BuilderNodeView };
const edgeTypes = { template: BuilderEdgeView };

export function BuilderFlow(props: BuilderCanvasProps) {
  const [nodeMenu, setNodeMenu] = useState<NodeContextMenuState | null>(null);
  const { measured, adopt, forget } = useMeasuredNodes();
  // the MiniMap is a preference, not data — toggled from the dock
  const [showMiniMap, setShowMiniMap] = useState(true);

  useEffect(() => {
    if (!nodeMenu) return;
    const dismiss = () => setNodeMenu(null);
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [nodeMenu]);

  // keep each edge's chip in a gap between cards (the dagre midpoint of a
  // rank-skipping edge lands on the card in between)
  const labelPositions = useMemo(
    () => edgeLabelPositions(props.nodes, props.edges, props.positions, measured),
    [props.nodes, props.edges, props.positions, measured]
  );
  // loop-back edges route underneath the cards in their span instead of
  // running straight behind the intermediate cards
  const edgePaths = useMemo(() => {
    const routes = loopEdgeRoutes(props.nodes, props.edges, props.positions, measured);
    return Object.fromEntries(Object.entries(routes).map(([index, route]) => [index, route.path]));
  }, [props.nodes, props.edges, props.positions, measured]);
  const { rfNodes, rfEdges } = useFlowElements({ ...props, labelPositions, edgePaths }, measured);
  const { onNodesChange, onEdgesChange } = useFlowChanges({
    adopt,
    forget,
    onNodeRemove: props.onNodeRemove,
    onNodeMove: props.onNodeMove,
    onNodeDragStop: props.onNodeDragStop,
    onEdgeRemove: props.onEdgeRemove,
  });

  return (
    <ReactFlow<FlowNode, FlowEdge>
      nodes={rfNodes}
      edges={rfEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onEdgeClick={(_e, edge) => props.onEdgeOpen(edgeIndexOf(edge.id))}
      onNodeContextMenu={(e, n) => {
        if (props.readonly || !props.onNodeDuplicate) return;
        e.preventDefault();
        e.stopPropagation();
        setNodeMenu({ x: e.clientX, y: e.clientY, nodeKey: n.id });
      }}
      onConnect={(c: Connection) => {
        if (c.source && c.target && c.source !== c.target) {
          props.onConnect(c.source, c.target, c.sourceHandle ?? null);
        }
      }}
      onPaneClick={() => {
        setNodeMenu(null);
        props.onPaneClick();
      }}
      nodesDraggable={!props.readonly}
      nodesConnectable={!props.readonly}
      isValidConnection={c => {
        if (!c.source || !c.target || c.source === c.target) return false;
        const branchLabel = typeof c.sourceHandle === 'string' && c.sourceHandle.length ? c.sourceHandle : null;
        return canConnectTemplateEdge(props.edges, c.source, c.target, branchLabel);
      }}
      fitView
      fitViewOptions={FIT_VIEW_OPTIONS}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      deleteKeyCode={props.readonly ? null : ['Backspace', 'Delete']}
      defaultEdgeOptions={{ type: 'template' }}
      proOptions={{ hideAttribution: true }}
      colorMode="dark"
    >
      <Background gap={22} size={1.4} className="!bg-background" />
      <Panel position="bottom-center">
        <CanvasDock
          readonly={props.readonly}
          showMiniMap={showMiniMap}
          onToggleMiniMap={() => setShowMiniMap(s => !s)}
          canUndo={props.canUndo}
          canRedo={props.canRedo}
          onUndo={props.onUndo}
          onRedo={props.onRedo}
          onTidyLayout={props.onTidyLayout}
        />
      </Panel>
      {showMiniMap && <CanvasMiniMap />}
      {props.onApi ? <ApiBridge onApi={props.onApi} /> : null}
      {nodeMenu && props.onNodeDuplicate ? (
        <NodeContextMenu menu={nodeMenu} onDuplicate={props.onNodeDuplicate} onClose={() => setNodeMenu(null)} />
      ) : null}
    </ReactFlow>
  );
}
