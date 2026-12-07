import { useMemo, useState, useCallback, useEffect, useRef } from "react";

import {
  Background, ControlButton, getViewportForBounds,
  useNodesInitialized,
  useReactFlow,
  useStore,
  Controls,
  ReactFlow,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react";

import "@xyflow/react/dist/style.css";
import "./dialogue-graph.css";

import type {
  DialogueGraph as Graph,
  GraphNode,
  GraphEdge,
} from "../graph/contract";

import { EDGE_STYLE, NODE_H, NODE_W, type Box, toFlow } from "../graph/toFlow";
import { referenceCounts, type SearchSelection } from "../editor/search";
import { searchOnGraph } from "../editor/graphSearch";
import { SearchMatchContext, DialogueNode, PlaytestGraphContext, type PlaytestGraphMarks } from "./DialogueNode";
import { analyzeLine } from "../editor/highlight";
import { PaintedText } from "../editor/PaintedText";
import { graphBounds, labelSpots, placeLabels } from "../graph/labels";
import { EdgeLabelContext } from "./edgeLabels";
import { LabeledEdge } from "./LabeledEdge";
import { ConditionText } from "./EdgeLabelText";
import { LoopEdge } from "./LoopEdge";


// Keep these outside the component to avoid recreating them on each render.
const nodeTypes = { dialogue: DialogueNode };
const edgeTypes = { default: LabeledEdge, loop: LoopEdge };


interface Props {
  graph: Graph;
  playtest?: PlaytestGraphMarks | null;
  selection: SearchSelection;
  graphMarkdown: string;
  findReferences(id: string): void;
  savedPositions?: Map<string, { x: number; y: number }>;

  onSelectNode: (node: GraphNode) => void;
  onEditNode?: (node: GraphNode) => void;

  vertical?: boolean;
  rotateLabels?: boolean;

  onConnectNodes?: (
    from: string,
    to: string,
    kind: "choice" | "jump",
    label: string
  ) => void;

  onSelectEdge?: (edge: GraphEdge) => void;
  onPaneClick?: () => void;

  onMoveNode: (
    id: string,
    position: { x: number; y: number }
  ) => void;

  onSelectionChange?: (
    nodeIds: string[],
     edgeIds: string[]
    ) => void;
}


const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
// Keep the first view clear of the legend in the bottom-right corner.
const FIT_PADDING = { top: "6%", right: "5%", bottom: "72px", left: "5%" } as const;

function labelLayout(nodes: Node[], edges: Edge[], vertical: boolean, rotated: boolean, currentChoice?: string) {
  const boxes = new Map<string, Box>(nodes.map(node => [node.id, {
    x: node.position.x,
    y: node.position.y,
    width: node.measured?.width ?? node.width ?? Number(node.style?.width ?? NODE_W),
    height: node.measured?.height ?? node.height ?? Number(node.style?.height ?? NODE_H),
  }]));
  const links = edges.map(edge => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    loop: edge.type === "loop",
    lane: (edge.data as { lane?: number } | undefined)?.lane ?? 0,
    label: typeof edge.label === "string" ? edge.label : "",
  }));
  const spots = labelSpots(boxes, links, vertical, rotated);
  const steps = placeLabels([...boxes.values()], spots, currentChoice);
  return { steps, bounds: graphBounds(boxes, links, vertical, spots, steps) };
}

const FIT_ICON = "M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z";

const LEGEND = [
  ["Player choice", EDGE_STYLE.choice],
  ["Jump (ends the node)", EDGE_STYLE.jump],
  ["Jump (mid-dialogue)", EDGE_STYLE.midJump],
] as const;

const SEARCH_MIN_ZOOM = 1;

function playtestViewport(graph: Box, node: Box, width: number, height: number) {
  const area = { x: 14, y: 24, width: width - 28, height: height - 82 };
  const fit = Math.min(area.width / graph.width, area.height / graph.height, 1.08);
  const zoom = Math.min(Math.max(0.7, fit), area.width / node.width, area.height / node.height);

  function offset(start: number, span: number, center: number, length: number) {
    if (span * zoom <= length) return (length - span * zoom) / 2 - start * zoom;
    const centered = length / 2 - center * zoom;
    return Math.max(length - (start + span) * zoom, Math.min(-start * zoom, centered));
  }
  return {
    x: area.x + offset(graph.x, graph.width, node.x + node.width / 2, area.width),
    y: area.y + offset(graph.y, graph.height, node.y + node.height / 2, area.height),
    zoom,
  };
}

function GraphControls({ bounds, ids, selection, playingNode }: {
  bounds: Box; ids: string[]; selection: SearchSelection; playingNode?: string;
}) {
  const ready = useNodesInitialized();
  const width = useStore(s => s.width);
  const height = useStore(s => s.height);
  const nodeId = playingNode ?? (selection.current?.inGraph ? selection.current.node : null);
  const nodeHeight = useStore(s => nodeId ? s.nodeLookup.get(nodeId)?.measured.height : undefined);
  const { setViewport, getNodesBounds, getViewport } = useReactFlow();
  const latest = useRef(bounds);
  latest.current = bounds;
  const fit = useCallback((area: Box) => {
    if (area.width && area.height && width && height)
      void setViewport(getViewportForBounds(area, width, height, MIN_ZOOM, MAX_ZOOM, FIT_PADDING));
  }, [width, height, setViewport]);

  const previousSize = useRef({ width: 0, height: 0 });
  useEffect(() => {
    if (!ready || !width || !height) return;
    const resized = previousSize.current.width !== width || previousSize.current.height !== height;
    previousSize.current = { width, height };
    if (!nodeId || !nodeHeight) {
      if (resized) fit(latest.current);
      return;
    }
    const box = getNodesBounds([nodeId]);
    if (playingNode) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      void setViewport(playtestViewport(latest.current, box, width, height), { duration: reduced ? 0 : 420 });
      return;
    }
    const area = searchViewport(width, height, box);
    const maxFit = Math.min((area.width - 24) / box.width, (area.height - 24) / box.height);
    const zoom = Math.max(SEARCH_MIN_ZOOM, Math.min(getViewport().zoom, maxFit));
    void setViewport({
      x: area.x + area.width / 2 - (box.x + box.width / 2) * zoom,
      y: area.y + area.height / 2 - (box.y + box.height / 2) * zoom,
      zoom,
    });
  }, [selection, nodeId, playingNode, nodeHeight, ready, width, height, fit, getNodesBounds, getViewport, setViewport]);
  return <Controls showInteractive={false} showFitView={false}>
    <ControlButton className="react-flow__controls-fitview" title="Fit view" aria-label="Fit view" onClick={() => fit(latest.current)}>
      <svg viewBox="0 0 32 30" aria-hidden="true"><path d={FIT_ICON}/></svg>
    </ControlButton>
    {!!ids.length && <ControlButton className="fit-matches" title="Fit matches" aria-label="Fit matches" onClick={() => fit(getNodesBounds(ids))}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>
    </ControlButton>}
  </Controls>;
}

function searchViewport(width: number, height: number, box: Box): Box {
  const graph = document.getElementById("graph-root")!.getBoundingClientRect();
  const inspector = document.querySelector(".node-edit-panel:not([hidden])")?.getBoundingClientRect();
  if (!inspector || inspector.left >= graph.right) return { x: 0, y: 0, width, height };
  const beside = { x: 0, y: 0, width: inspector.left - graph.left, height };
  const below = { x: 0, y: inspector.bottom - graph.top, width, height: graph.bottom - inspector.bottom };
  const fits = (area: Box) => Math.min((area.width - 24) / box.width, (area.height - 24) / box.height);
  return fits(beside) >= fits(below) ? beside : below;
}

export function DialogueGraph({
  graph, playtest = null,
  savedPositions,
  selection, graphMarkdown, findReferences,
  onSelectNode,
  onMoveNode,
  onEditNode,
  vertical = false,
  rotateLabels = false,
  onConnectNodes,
  onSelectEdge,
  onSelectionChange,
  onPaneClick,
}: Props) {

  // Convert the graph data into React Flow nodes and edges.
  const { nodes, edges } = useMemo(
    () => {
      const flow = toFlow(graph, savedPositions, vertical, rotateLabels);
      return { ...flow, nodes: flow.nodes.map(node => ({ ...node, style: { width: node.style.width } })) };
    },
    [graph, savedPositions, vertical, rotateLabels]
  );

  const [liveNodes, setLiveNodes] = useState<Node[]>(nodes as Node[]);
  const [liveEdges, setLiveEdges] = useState<Edge[]>(edges as Edge[]);
  const [drawnNodes, setDrawnNodes] = useState(nodes);

  // Update React Flow when the parsed graph or layout changes.
  if (drawnNodes !== nodes) {
    setDrawnNodes(nodes);
    setLiveNodes(nodes as Node[]);
    setLiveEdges(edges as Edge[]);
  }

  // Create a new connection by dragging between node handles.
  const connect = useCallback(
    (connection: Connection) => {
      if (
        !connection.source ||
        !connection.target ||
        !onConnectNodes
      ) {
        return;
      }

      const kind = window.confirm(
        "Player choice? OK = choice, Cancel = automatic jump"
      )
        ? "choice"
        : "jump";

      const label =
        kind === "choice"
          ? window.prompt("Choice text:", "Continue")
          : "";

      if (label === null || (kind === "choice" && !label.trim())) {
        return;
      }

      onConnectNodes(
        connection.source,
        connection.target,
        kind,
        label ?? ""
      );
    },
    [onConnectNodes]
  );

  const [hovering, setHovering] = useState<string | null>(null);
  const sources = useMemo(() => new Set(graph.edges.filter(e => e.target === hovering).map(e => e.source)), [graph, hovering]);
  const references = useMemo(() => referenceCounts(graphMarkdown), [graphMarkdown]);
  const { byNode, byEdge, current, currentEdge, graphOnly } = useMemo(
    () => searchOnGraph(selection, graph, graphMarkdown), [selection, graph, graphMarkdown]);
  const { steps, bounds } = useMemo(() => labelLayout(liveNodes, liveEdges, vertical, rotateLabels, currentEdge),
    [liveNodes, liveEdges, vertical, rotateLabels, currentEdge]);

  const displayedEdges = liveEdges.map(edge => {
    const incoming = hovering && edge.target === hovering;
    const preview = playtest?.preview?.edgeId === edge.id;
    const visited = playtest?.run.visitedEdges.has(edge.id);
    const state = preview ? "play-preview" : visited ? "play-visited" : hovering ? (incoming ? "incoming" : "faded") : "";
    const hits = byEdge.get(edge.id) ?? [];
    let label = edge.label;
    if (hits.length && typeof label === "string") {
      const text = hits[0].text;
      const quote = analyzeLine(text).choice!;
      const condition = edge.data?.condition as string | null | undefined;
      const prefix = condition ? <ConditionText condition={condition} /> : null;
      label = <>{prefix}<PaintedText text={text} hits={hits} current={current} from={quote.start} to={quote.end}/></>;
    }
    return { ...edge, label, data: { ...edge.data, traversal: playtest?.run.lastEdgeId === edge.id ? playtest.run.log.length : undefined, labelClass: state + (hits.length ? " has-match" : !hovering && byNode.size ? " search-dim" : "") },
      style: preview || visited ? { ...edge.style, stroke: "#245c9a", strokeWidth: 3,
        strokeDasharray: preview ? "5 4" : edge.style?.strokeDasharray } : incoming ? { ...edge.style, stroke: "#245c9a", strokeWidth: 2.6 } : { ...edge.style, opacity: hovering ? .22 : 1 },
      markerEnd: (incoming || visited || preview) && typeof edge.markerEnd === "object" ? { ...edge.markerEnd, color: "#245c9a" } : edge.markerEnd };
  });

  return (
    <div className="dlg-canvas">
      <PlaytestGraphContext.Provider value={playtest}>
      <SearchMatchContext.Provider value={{ byNode, current, references, graphOnly, findReferences, hovering, sources }}>
      <EdgeLabelContext.Provider value={steps}>
      <ReactFlow
        nodes={liveNodes}
        edges={displayedEdges}
        onNodeMouseEnter={(_, node) => setHovering(node.id)}
        onNodeMouseLeave={() => setHovering(null)}

        onNodesChange={(changes: NodeChange<Node>[]) =>
          setLiveNodes(current => applyNodeChanges(changes, current))
        }

        onEdgesChange={(changes: EdgeChange<Edge>[]) =>
          setLiveEdges(current => applyEdgeChanges(changes, current))
        }

        onConnect={connect}

        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}

        onSelectionChange={({ nodes, edges }) => {
          onSelectionChange?.(
            nodes.map(node => node.id),
            edges.map(edge => edge.id)
          );
        }}

        onEdgeClick={(_, edge) => {
          const original = graph.edges.find(
            item => item.id === edge.id
          );

          if (original) {
            onSelectEdge?.(original);
          }
        }}

        onNodeClick={(event, node) => {
          if (event.shiftKey) return;
          onSelectNode(node.data as GraphNode);
        }}

        onPaneClick={onPaneClick}

        onNodeDragStop={(_, _node, nodes) =>
          nodes.forEach(node => onMoveNode(node.id, node.position))
        }
        onSelectionDragStop={(_, nodes) =>
          nodes.forEach(node => onMoveNode(node.id, node.position))
        }

        nodesDraggable={!playtest}
        nodesConnectable={Boolean(onConnectNodes)}
        edgesReconnectable={false}
        deleteKeyCode={null}

        multiSelectionKeyCode="Shift"
        selectionKeyCode="Shift"

        minZoom={MIN_ZOOM}

        key={`${graph.snapshot_id}-${vertical}-${rotateLabels}`}
      >
        <Background gap={24} />
        <GraphControls bounds={bounds} playingNode={playtest?.run.nodeId} selection={selection} ids={liveNodes.filter(node => byNode.has(node.id)).map(node => node.id)} />
      </ReactFlow>
      </EdgeLabelContext.Provider>
      </SearchMatchContext.Provider>
      </PlaytestGraphContext.Provider>

      {onEditNode && (
        <div className="dlg-edit-hint">
          Click a node to select it, then use Edit node.
        </div>
      )}

      <div className="dlg-legend" aria-label="Edge legend">
        {playtest ? <>
          <span className="dlg-legend__item"><i className="dlg-legend__current" />Current node</span>
          <span className="dlg-legend__item"><i className="dlg-legend__path" />Path taken</span>
        </> : LEGEND.map(([label, style]) => (
          <span className="dlg-legend__item" key={label}>
            <svg width="28" height="8" aria-hidden>
              <line x1="0" y1="4" x2="28" y2="4" {...style} />
            </svg>
            <span>{label}</span>
          </span>
        ))}
      </div>


    </div>
  );
}
