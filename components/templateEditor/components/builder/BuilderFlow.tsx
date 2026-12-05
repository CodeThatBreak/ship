"use client";
/**
 * The flow canvas body (split from the BuilderCanvas container): maps the
 * page's draft graph onto @xyflow/react nodes/edges, routes RF change events
 * back to the page (moves, keyboard deletes, connects) and hosts the
 * helpers/MiniMap and the bottom-center control dock (undo/redo, zoom, fit
 * view, minimap toggle, tidy layout — shadcn buttons; the attribution
 * watermark is hidden via proOptions). The provider wrapper lives in
 * BuilderCanvas.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Background,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  useStore,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { LayoutGrid, Map, Maximize, Minus, Plus, Redo2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from '../../../ui/button';
import { Separator } from '../../../ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../ui/tooltip';
import type { EditorEdge, EditorNode } from '../../types';
import { BuilderNodeView, type BuilderNodeData } from "./BuilderNodeView";
import { BuilderEdgeView, edgeIndexOf, type BuilderEdgeData } from "./BuilderEdgeView";
import { ApiBridge } from "./BuilderApiBridge";
import { canConnectTemplateEdge } from '../../utils/graphEdges';

import { START_NODE_TEMPLATE_ID } from '../../draft';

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

type FlowNode = Node<BuilderNodeData>;
type FlowEdge = Edge<BuilderEdgeData>;

const nodeTypes = { template: BuilderNodeView };
const edgeTypes = { template: BuilderEdgeView };

type MeasuredSize = { width: number; height: number };

/** canvas tuning values */
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 1.75;
const FIT_VIEW_OPTIONS = { padding: 0.25, maxZoom: 1 } as const;
const ZOOM_ANIMATION = { duration: 150 } as const;

/** An icon control in the canvas dock — shadcn button with a tooltip. */
function DockButton({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** pressed state for toggles — the icon lights up while the feature is on */
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            aria-pressed={active === undefined ? undefined : active}
            onClick={onClick}
            className={cn(
              "text-muted-foreground hover:text-foreground",
              active && "bg-muted text-foreground",
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function BuilderFlow(props: BuilderCanvasProps) {
  const [nodeMenu, setNodeMenu] = useState<{
    x: number;
    y: number;
    nodeKey: string;
  } | null>(null);
  // React Flow measures each node and reports it as a `dimensions` change.
  // The controlled nodes we hand back must carry `measured`, otherwise every
  // time the graph is replaced (a layout autosave re-seeds the draft) React
  // Flow re-adopts unmeasured nodes and dragging logs error #015 — nodes can
  // render at zero size until the observer measures them again.
  const [measured, setMeasured] = useState<Record<string, MeasuredSize>>({});
  // the MiniMap is a preference, not data — toggled from the dock
  const [showMiniMap, setShowMiniMap] = useState(true);
  // Canvas controls (the dock replaces RF's default Controls): the canvas is
  // inside ReactFlowProvider (BuilderCanvas), so the flow instance is
  // available here.
  const { zoomIn, zoomOut, fitView } = useReactFlow<FlowNode, FlowEdge>();
  const zoom = useStore((s) => s.transform[2]);

  useEffect(() => {
    if (!nodeMenu) return;
    const dismiss = () => setNodeMenu(null);
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [nodeMenu]);

  const rfNodes: FlowNode[] = useMemo(
    () =>
      props.nodes.map((n) => ({
        id: n.key,
        type: "template",
        position: props.positions[n.key] ?? { x: 0, y: 0 },
        measured: measured[n.key],
        selected: props.selectedNodeKey === n.key,
        data: {
          node: n,
          selected: props.selectedNodeKey === n.key,
          readonly: props.readonly,
          unlinked: props.edges.every((e) => e.from !== n.key && e.to !== n.key),
          choices: props.branchChoices?.[n.key],
          problems: props.nodeProblems?.[n.key],
          onOpen: props.onNodeOpen,
        },
        draggable: !props.readonly,
        connectable: !props.readonly,
        // keyboard deletes respect editability; the Start node is never
        // deletable (the page guards this too)
        deletable: !props.readonly && n.nodeTemplateId !== START_NODE_TEMPLATE_ID,
      })),
    [props.nodes, props.edges, props.positions, props.selectedNodeKey, props.readonly, props.onNodeOpen, props.branchChoices, props.nodeProblems, measured],
  );

  const rfEdges: FlowEdge[] = useMemo(
    () =>
      props.edges.map((e, i) => {
        const selected = props.selectedEdgeIndex === i;
        return {
          id: `edge${i}`,
          type: "template",
          source: e.from,
          target: e.to,
          selected,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: selected ? "#3b82f6" : "#64748b",
            width: 16,
            height: 16,
          },
          deletable: !props.readonly,
          data: { edge: e, selected, problem: props.edgeProblems?.[i], onOpen: props.onEdgeOpen },
        };
      }),
    [props.edges, props.selectedEdgeIndex, props.onEdgeOpen, props.edgeProblems, props.readonly],
  );

  const onNodesChange = (changes: NodeChange<FlowNode>[]) => {
    for (const c of changes) {
      // Backspace/Delete on a selected node — the page applies it to the draft
      // (removing the node and its edges); positions keep autosaving as before
      if (c.type === "remove") {
        setMeasured((cur) => {
          if (!(c.id in cur)) return cur;
          const next = { ...cur };
          delete next[c.id];
          return next;
        });
        props.onNodeRemove?.(c.id);
        continue;
      }
      // The ResizeObserver's dimensions change must be written back onto the
      // controlled nodes (see React Flow's applyNodeChanges). Without it the
      // recreated nodes are unmeasured and React Flow logs error #015 on drag.
      if (c.type === "dimensions") {
        if (!c.dimensions) continue;
        const size = c.dimensions;
        setMeasured((cur) => {
          const prev = cur[c.id];
          if (prev && prev.width === size.width && prev.height === size.height) {
            return cur;
          }
          return { ...cur, [c.id]: size };
        });
        continue;
      }
      if (c.type !== "position" || !c.position) continue;
      props.onNodeMove(c.id, c.position.x, c.position.y);
      if (c.dragging === false) props.onNodeDragStop?.(c.id, c.position.x, c.position.y);
    }
  };
  const onEdgesChange = (changes: EdgeChange<FlowEdge>[]) => {
    // selection styling is derived — clicks open the edge drawer; keyboard
    // deletes route back to the page by draft-edge index
    for (const c of changes) {
      if (c.type !== "remove") continue;
      const idx = edgeIndexOf(c.id);
      if (Number.isFinite(idx)) props.onEdgeRemove?.(idx);
    }
  };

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
      isValidConnection={(c) => {
        if (!c.source || !c.target || c.source === c.target) return false;
        const branchLabel =
          typeof c.sourceHandle === "string" && c.sourceHandle.length ? c.sourceHandle : null;
        return canConnectTemplateEdge(props.edges, c.source, c.target, branchLabel);
      }}
      fitView
      fitViewOptions={FIT_VIEW_OPTIONS}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      deleteKeyCode={props.readonly ? null : ["Backspace", "Delete"]}
      defaultEdgeOptions={{ type: "template" }}
      proOptions={{ hideAttribution: true }}
      colorMode="dark"
    >
      <Background gap={22} size={1.4} className="!bg-background" />
      <Panel position="bottom-center">
        <div className="flex items-center gap-0.5 rounded-xl border border-border/70 bg-card/85 p-1 shadow-panel backdrop-blur-md">
          {!props.readonly && props.onUndo && props.onRedo && (
            <>
              <DockButton
                label="Undo (⌘Z)"
                onClick={props.onUndo}
                disabled={!props.canUndo}
              >
                <Undo2 size={14} />
              </DockButton>
              <DockButton
                label="Redo (⇧⌘Z)"
                onClick={props.onRedo}
                disabled={!props.canRedo}
              >
                <Redo2 size={14} />
              </DockButton>
              <Separator orientation="vertical" className="mx-0.5 h-5 self-center" />
            </>
          )}
          <DockButton
            label="Zoom out"
            onClick={() => zoomOut(ZOOM_ANIMATION)}
            disabled={zoom <= MIN_ZOOM}
          >
            <Minus size={14} />
          </DockButton>
          <span
            className="w-11 select-none text-center text-[11px] font-medium tabular-nums text-muted-foreground"
            title="Current zoom"
          >
            {Math.round(zoom * 100)}%
          </span>
          <DockButton
            label="Zoom in"
            onClick={() => zoomIn(ZOOM_ANIMATION)}
            disabled={zoom >= MAX_ZOOM}
          >
            <Plus size={14} />
          </DockButton>
          <Separator orientation="vertical" className="mx-0.5 h-5 self-center" />
          <DockButton label="Fit view" onClick={fitView}>
            <Maximize size={14} />
          </DockButton>
          <DockButton
            label={showMiniMap ? "Hide minimap" : "Show minimap"}
            onClick={() => setShowMiniMap((s) => !s)}
            active={showMiniMap}
          >
            <Map size={14} />
          </DockButton>
          {!props.readonly && props.onTidyLayout && (
            <>
              <Separator orientation="vertical" className="mx-0.5 h-5 self-center" />
              <DockButton
                label="Tidy layout — auto-arrange left to right"
                onClick={props.onTidyLayout}
              >
                <LayoutGrid size={14} />
              </DockButton>
            </>
          )}
        </div>
      </Panel>
      {showMiniMap && (
        <MiniMap
          pannable
          position="bottom-right"
          className="!border !border-border !rounded-lg !bg-card overflow-hidden"
          nodeColor={() => "#52525b"}
          nodeStrokeColor={(n) => ((n.data as BuilderNodeData | undefined)?.selected ? "#3b82f6" : "transparent")}
          maskColor="oklch(0.141 0.005 285.823 / 0.6)"
        />
      )}
      {props.onApi ? <ApiBridge onApi={props.onApi} /> : null}
      {nodeMenu && props.onNodeDuplicate ? (
        <div
          className="fixed z-50 min-w-[9rem] rounded-lg border border-border bg-card py-1 shadow-lg"
          style={{ left: nodeMenu.x, top: nodeMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="w-full px-3 py-1.5 text-left text-[12px] hover:bg-muted"
            onClick={() => {
              props.onNodeDuplicate?.(nodeMenu.nodeKey);
              setNodeMenu(null);
            }}
          >
            Duplicate node
          </button>
        </div>
      ) : null}
    </ReactFlow>
  );
}
