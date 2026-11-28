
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

import { NODE_H, NODE_W, type Box, toFlow } from "../graph/toFlow";
import type { SearchMatch, SearchSelection } from "../editor/search";
import { SearchMatchContext, DialogueNode } from "./DialogueNode";
import { analyzeLine } from "../editor/highlight";
import { PaintedText } from "../editor/SearchSidebar";
import { graphBounds, labelSpots, placeLabels } from "../graph/labels";
import { EdgeLabelContext } from "./edgeLabels";
import { LabeledEdge } from "./LabeledEdge";
import { LoopEdge } from "./LoopEdge";


// Keep these outside the component to avoid recreating them on each render.
const nodeTypes = { dialogue: DialogueNode };
const edgeTypes = { default: LabeledEdge, loop: LoopEdge };


interface Props {
  graph: Graph;
  selection: SearchSelection;
  references: Map<string, number>;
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

/** Where each shown label sits along its link, and the area fitting the view must show. */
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

// At native scale the card body is 12 px and its highlighted code rows are 11 px.
const SEARCH_MIN_ZOOM = 1;

function GraphControls({ bounds, ids, selection }: { bounds: Box; ids: string[]; selection: SearchSelection }) {
  const ready = useNodesInitialized();
  const width = useStore(s => s.width);
  const height = useStore(s => s.height);
  const nodeId = selection.current?.inGraph ? selection.current.node : null;
  // Search can add a code row. Center using the updated card height as soon as it is measured.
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
    const area = searchViewport(width, height, box);
    const maxFit = Math.min((area.width - 24) / box.width, (area.height - 24) / box.height);
    const zoom = Math.max(SEARCH_MIN_ZOOM, Math.min(getViewport().zoom, maxFit));
    void setViewport({
      x: area.x + area.width / 2 - (box.x + box.width / 2) * zoom,
      y: area.y + area.height / 2 - (box.y + box.height / 2) * zoom,
      zoom,
    });
  }, [selection, nodeId, nodeHeight, ready, width, height, fit, getNodesBounds, getViewport, setViewport]);
  return <Controls showInteractive={false} showFitView={false}>
    <ControlButton className="react-flow__controls-fitview" title="Fit view" aria-label="Fit view" onClick={() => fit(latest.current)}>
      <svg viewBox="0 0 32 30" aria-hidden="true"><path d={FIT_ICON}/></svg>
    </ControlButton>
    {!!ids.length && <ControlButton className="fit-matches" title="Fit matches" aria-label="Fit matches" onClick={() => fit(getNodesBounds(ids))}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>
    </ControlButton>}
  </Controls>;
}

/** Keep unapplied edits visible when the inspector occupies part of the canvas. */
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
  graph,
  savedPositions,
  selection, references, graphMarkdown, findReferences,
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

  const { current: searchMatch, hits: searchHits } = selection;

  // Convert the graph data into React Flow nodes and edges.
  const { nodes, edges } = useMemo(
    () => {
      const flow = toFlow(graph, savedPositions, vertical, rotateLabels);
      // Let React Flow measure cards again when a search adds a row inside one.
      return { ...flow, nodes: flow.nodes.map(node => ({ ...node, style: { width: node.style.width } })) };
    },
    [graph, savedPositions, vertical, rotateLabels]
  );

  const [liveNodes, setLiveNodes] = useState<Node[]>(nodes as Node[]);
  const [liveEdges, setLiveEdges] = useState<Edge[]>(edges as Edge[]);

  // Update React Flow when the parsed graph or layout changes.
  useEffect(() => {
    setLiveNodes(nodes as Node[]);
  }, [nodes]);

  useEffect(() => {
    setLiveEdges(edges as Edge[]);
  }, [edges]);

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
  const graphOnly = useMemo(() => new Set(searchHits.filter(h => h.line === null).map(h => h.node)), [searchHits]);
  const byNode = useMemo(() => {
    const result = new Map<string, SearchMatch[]>();
    for (const hit of searchHits) {
      if (!hit.inGraph || !hit.node) continue;
      const h = hit.graphVersion ?? hit;
      const items = result.get(h.node);
      if (items) items.push(h); else result.set(h.node, [h]);
    }
    return result;
  }, [searchHits]);
  const current = searchMatch?.inGraph ? searchMatch.graphVersion ?? searchMatch : null;
  // Pair choice lines with their actual edges even when unapplied source offsets have shifted.
  const choiceLines = useMemo(() => {
    const result = new Map<string, number>();
    const buckets = new Map<string, GraphEdge[]>();
    for (const edge of graph.edges) {
      if (edge.kind !== "choice") continue;
      const key = JSON.stringify([edge.source, edge.target, edge.label, edge.condition || ""]);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(edge); else buckets.set(key, [edge]);
    }
    let owner = "";
    for (const [i, line] of graphMarkdown.split("\n").entries()) {
      const info = analyzeLine(line);
      if (info.nodeId) owner = info.nodeId;
      if (!info.choice) continue;
      const cond = /^\s*\*\s*\[if\s+([^\]]+)\]/.exec(line)?.[1].trim() ?? "";
      const key = JSON.stringify([owner, info.reference, line.slice(info.choice.start, info.choice.end), cond]);
      const edge = buckets.get(key)?.shift();
      if (edge) result.set(edge.id, i + 1);
    }
    return result;
  }, [graph, graphMarkdown]);

  const currentChoice = current?.kind === "Choices"
    ? [...choiceLines].find(([, line]) => line === current.graphLine)?.[0] : undefined;
  const { steps, bounds } = useMemo(() => labelLayout(liveNodes, liveEdges, vertical, rotateLabels, currentChoice),
    [liveNodes, liveEdges, vertical, rotateLabels, currentChoice]);

  const displayedEdges = liveEdges.map(edge => {
    const incoming = hovering && edge.target === hovering;
    const state = hovering ? (incoming ? "incoming" : "faded") : "";
    const hits = byNode.get(edge.source)?.filter(h => h.kind === "Choices" && h.graphLine === choiceLines.get(edge.id)) ?? [];
    let label = edge.label;
    if (hits.length && typeof label === "string") {
      const text = hits[0].text;
      const quote = analyzeLine(text).choice!;
      const prefix = edge.data?.condition ? `[if ${edge.data.condition}] ` : "";
      label = <>{prefix}<PaintedText text={text} hits={hits} current={current} from={quote.start} to={quote.end}/></>;
    }
    return { ...edge, label, data: { ...edge.data, labelClass: state + (hits.length ? " has-match" : !hovering && byNode.size ? " search-dim" : "") },
      style: incoming ? { ...edge.style, stroke: "#245c9a", strokeWidth: 2.6 } : { ...edge.style, opacity: hovering ? .22 : 1 },
      markerEnd: incoming && typeof edge.markerEnd === "object" ? { ...edge.markerEnd, color: "#245c9a" } : edge.markerEnd };
  });

  return (
    <div className="dlg-canvas">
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

        nodesConnectable={Boolean(onConnectNodes)}
        edgesReconnectable={false}
        deleteKeyCode={null}

        multiSelectionKeyCode="Shift"
        selectionKeyCode="Shift"

        minZoom={0.1}

        key={`${graph.snapshot_id}-${vertical}-${rotateLabels}`}
      >
        <Background gap={24} />
        <GraphControls bounds={bounds} selection={selection} ids={liveNodes.filter(node => byNode.has(node.id)).map(node => node.id)} />
      </ReactFlow>
      </EdgeLabelContext.Provider>
      </SearchMatchContext.Provider>

      {onEditNode && (
        <div className="dlg-edit-hint">
          Click a node to select it, then use Edit node.
        </div>
      )}

      <div className="dlg-legend" aria-label="Edge legend">
        <span className="dlg-legend__item">
          <svg width="28" height="8" aria-hidden>
            <line
              x1="0"
              y1="4"
              x2="28"
              y2="4"
              stroke="#344454"
              strokeWidth="1.6"
            />
          </svg>
          <span>Player choice</span>
        </span>

        <span className="dlg-legend__item">
          <svg width="28" height="8" aria-hidden>
            <line
              x1="0"
              y1="4"
              x2="28"
              y2="4"
              stroke="#b7791f"
              strokeWidth="2.6"
            />
          </svg>
          <span>Jump (ends the node)</span>
        </span>

        <span className="dlg-legend__item">
          <svg width="28" height="8" aria-hidden>
            <line
              x1="0"
              y1="4"
              x2="28"
              y2="4"
              stroke="#b7791f"
              strokeWidth="2.6"
              strokeDasharray="2 5"
              strokeLinecap="round"
            />
          </svg>
          <span>Jump (mid-dialogue)</span>
        </span>
      </div>

      {graph.diagnostics.length > 0 && (
        <ul className="dlg-diagnostics">
          {graph.diagnostics.map((d, i) => (
            <li key={i}>
              Line {d.line ?? "?"}: {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
