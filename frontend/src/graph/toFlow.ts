/**
 * Converts the dialogue graph contract into the nodes and edges that React Flow draws.
 *
 * Every function here is pure and imports neither React nor @xyflow/react, so
 * the logic runs under `node --test` without a browser. The returned objects
 * match the structure of React Flow's Node and Edge types, so DialogueGraph.tsx
 * can pass them straight to <ReactFlow>.
 *
 * - Choices are solid. Jumps are solid when they end their node or are its only
 *   exit; other jumps are dotted.
 * - A depth-first search marks edges that point back to a node on the current
 *   path, including self-loops.
 * - Nodes use a left-to-right layered layout, with vertical layout available.
 * - Loop edges travel through column gaps and under every node in their span.
 */

import type { DialogueGraph, GraphEdge, GraphNode } from "./contract";

export const NODE_W = 240;
export const NODE_H = 96;

/** Reserve enough space for dialogue wrapping before React Flow measures nodes. */
export function nodeHeight(node: GraphNode): number {
  const lines = node.dialogue_lines?.length
    ? node.dialogue_lines.map((line) => `${line.speaker}: ${line.text}`)
    : [node.preview || "No dialogue lines"];
  const wrappedLines = lines.reduce(
    (total, line) =>
      total +
      Math.max(
        1,
        ...line.split("\n").map((part) => Math.ceil(part.length / 16))
      ),
    0
  );

  return Math.max(
    NODE_H,
    64 + wrappedLines * 19 + Math.max(0, lines.length - 1) * 5
  );
}

const GAP_X = 120;
const GAP_Y = 48;
export const LOOP_MARGIN = 28;
const LANE_STEP = 16;

export const EDGE_STYLE = {
  choice: { stroke: "#344454", strokeWidth: 1.6 },
  jump: { stroke: "#b7791f", strokeWidth: 2.6 },
  midJump: {
    stroke: "#b7791f",
    strokeWidth: 2.6,
    strokeDasharray: "2 5",
    strokeLinecap: "round",
  },
} as const;

/**
 * A jump is solid if it ends its node or is its only exit. Mid-node jumps with
 * dialogue or choices after them are dotted.
 */
export function edgeStyle(edge: GraphEdge, outgoingCount: number) {
  if (edge.kind === "choice") return EDGE_STYLE.choice;
  const endsNode = "ends_node" in edge && edge.ends_node === true;
  return endsNode || outgoingCount === 1
    ? EDGE_STYLE.jump
    : EDGE_STYLE.midJump;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DialogueNodeData extends GraphNode {
  exits?: { choices: number; jumps: number };
}

export interface FlowNode {
  id: string;
  type: "dialogue";
  position: { x: number; y: number };
  data: DialogueNodeData;
  style: { width: number; height: number };
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle: "out";
  targetHandle: "in";
  type: "default" | "loop";
  label?: string;
  style: Record<string, string | number>;
  markerEnd: { type: "arrowclosed"; color: string };
  data: {
    kind: GraphEdge["kind"];
    condition: string | null;
    backEdge: boolean;
    lane: number;
    rotateLabels: boolean;
    vertical: boolean;
  };
}

function startNodeIds(graph: DialogueGraph): Set<string> {
  const starts = Array.isArray(graph.start_nodes) ? graph.start_nodes : [];
  const legacyStart =
    "start" in graph && typeof graph.start === "string" ? [graph.start] : [];
  return new Set([...starts, ...legacyStart]);
}

/** Edges that point back to a node already on the DFS path, including self-loops. */
export function findBackEdges(graph: DialogueGraph): Set<string> {
  const outgoing = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source)!.push(edge);
  }

  const backEdges = new Set<string>();
  const state = new Map<string, "active" | "done">();
  const roots = [
    ...startNodeIds(graph),
    ...graph.nodes.map((node) => node.id),
  ];

  // An explicit stack avoids recursion overflow on long conversations.
  for (const id of roots) {
    if (state.has(id)) continue;
    state.set(id, "active");
    const stack = [{ id, next: 0 }];

    while (stack.length) {
      const frame = stack[stack.length - 1];
      const edges = outgoing.get(frame.id) ?? [];
      if (frame.next === edges.length) {
        state.set(frame.id, "done");
        stack.pop();
        continue;
      }

      const edge = edges[frame.next++];
      const targetState = state.get(edge.target);
      if (targetState === "active") {
        backEdges.add(edge.id);
      } else if (targetState === undefined) {
        state.set(edge.target, "active");
        stack.push({ id: edge.target, next: 0 });
      }
    }
  }

  return backEdges;
}

/** Left-to-right layered layout: rank is the longest forward path from a root. */
export function layout(
  graph: DialogueGraph,
  backEdges: Set<string>
): Map<string, Box> {
  const forward = graph.edges.filter((edge) => !backEdges.has(edge.id));
  const outgoing = new Map<string, GraphEdge[]>();
  const indegree = new Map(graph.nodes.map((node) => [node.id, 0]));

  for (const edge of forward) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source)!.push(edge);
  }

  const rank = new Map(graph.nodes.map((node) => [node.id, 0]));
  const queue = graph.nodes
    .filter((node) => indegree.get(node.id) === 0)
    .map((node) => node.id);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor];
    for (const edge of outgoing.get(id) ?? []) {
      rank.set(
        edge.target,
        Math.max(rank.get(edge.target)!, rank.get(id)! + 1)
      );
      indegree.set(edge.target, indegree.get(edge.target)! - 1);
      if (indegree.get(edge.target) === 0) queue.push(edge.target);
    }
  }

  const columnGap = [...outgoing.values()].some(links => links.length > 2) ? 180 : GAP_X;
  const nextYInRank = new Map<number, number>();
  const boxes = new Map<string, Box>();
  for (const node of graph.nodes) {
    const nodeRank = rank.get(node.id)!;
    const y = nextYInRank.get(nodeRank) ?? 0;
    const height = nodeHeight(node);
    nextYInRank.set(nodeRank, y + height + GAP_Y);
    boxes.set(node.id, {
      x: nodeRank * (NODE_W + columnGap),
      y,
      width: NODE_W,
      height,
    });
  }

  return boxes;
}

export function verticalLayout(boxes: Map<string, Box>): Map<string, { x: number; y: number }> {
  const rows = new Map<number, [string, Box][]>();
  for (const entry of boxes) {
    const rank = entry[1].x;
    if (!rows.has(rank)) rows.set(rank, []);
    rows.get(rank)!.push(entry);
  }
  const positions = new Map<string, { x: number; y: number }>();
  let top = 0;
  for (const rank of [...rows.keys()].sort((a, b) => a - b)) {
    const row = rows.get(rank)!.sort((a, b) => a[1].y - b[1].y);
    let tallest = 0;
    row.forEach(([id, box], index) => {
      positions.set(id, { x: index * (NODE_W + GAP_Y), y: top });
      tallest = Math.max(tallest, box.height);
    });
    top += Math.max(NODE_W, tallest) + GAP_X;
  }
  return positions;
}

// Space a loop needs past its line for the label: up to two lines, centred on the line.
const LOOP_LABEL_ROOM = 24;

/**
 * The boxes a node's loop back to itself must clear: the node, plus any node too close
 * past it (below, or to the right when vertical) to fit the loop and its label, and so on
 * outward. Other nodes are ignored, so the loop hugs its node and follows it when dragged.
 */
export function selfLoopObstacles<T extends Box>(boxes: Iterable<T>, own: T, vertical: boolean, lane = 0): T[] {
  const room = LOOP_MARGIN + lane * LANE_STEP + LOOP_LABEL_ROOM;
  const kept = [own];
  const near = vertical ? own.x + own.width : own.y + own.height;
  let edge = near;
  const others = [...boxes].filter(box => box !== own);
  for (let grew = true; grew; ) {
    grew = false;
    for (const box of others) {
      if (kept.includes(box)) continue;
      const across = vertical
        ? box.y <= own.y + own.height && box.y + box.height >= own.y
        : box.x <= own.x + own.width && box.x + box.width >= own.x;
      const start = vertical ? box.x : box.y;
      const end = vertical ? box.x + box.width : box.y + box.height;
      if (across && start < edge + room && end > near) {
        kept.push(box);
        edge = Math.max(edge, end);
        grew = true;
      }
    }
  }
  return kept;
}

/** Lowest y a loop must pass to avoid nodes in the horizontal span. */
export function loopClearance(
  boxes: Iterable<Box>,
  x1: number,
  x2: number,
  lane = 0
): number {
  const [lo, hi] = x1 < x2 ? [x1, x2] : [x2, x1];
  let bottom = -Infinity;
  for (const box of boxes) {
    if (box.x <= hi && box.x + box.width >= lo) {
      bottom = Math.max(bottom, box.y + box.height);
    }
  }
  return bottom + LOOP_MARGIN + lane * LANE_STEP;
}

export const LOOP_GUTTER = GAP_X / 2 - 12;
const RADIUS = 14;

/**
 * Route a loop out the source's right side, under every node in its span, and
 * back through the gap left of the target. `points` are the corners used by
 * tests to check that no nodes are crossed.
 */
export function loopPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  clearY: number,
  lane = 0
) {
  // Additional loops get deeper lanes without moving a side gutter into a node.
  const gutter = Math.max(RADIUS + 4, LOOP_GUTTER - lane * 12);
  const xr = sx + gutter;
  const xl = tx - gutter;
  const r = RADIUS;
  const path = [
    `M ${sx},${sy}`,
    `L ${xr - r},${sy} Q ${xr},${sy} ${xr},${sy + r}`,
    `L ${xr},${clearY - r} Q ${xr},${clearY} ${xr - r},${clearY}`,
    `L ${xl + r},${clearY} Q ${xl},${clearY} ${xl},${clearY - r}`,
    `L ${xl},${ty + r} Q ${xl},${ty} ${xl + r},${ty}`,
    `L ${tx},${ty}`,
  ].join(" ");
  const points = [
    [sx, sy],
    [xr, sy],
    [xr, clearY],
    [xl, clearY],
    [xl, ty],
    [tx, ty],
  ] as const;

  return { path, points };
}

export function loopClearanceX(
  boxes: Iterable<Box>,
  y1: number,
  y2: number,
  lane = 0
): number {
  const [lo, hi] = y1 < y2 ? [y1, y2] : [y2, y1];
  let right = -Infinity;
  for (const box of boxes) {
    if (box.y <= hi && box.y + box.height >= lo) {
      right = Math.max(right, box.x + box.width);
    }
  }
  return right + LOOP_MARGIN + lane * LANE_STEP;
}

function runBelow(boxes: Box[], x1: number, x2: number, from: number, y: number) {
  for (let moved = true; moved; ) {
    moved = false;
    for (const box of boxes) {
      const bottom = box.y + box.height + LOOP_MARGIN;
      if (box.x < x2 && box.x + box.width > x1 && box.y < y && box.y + box.height > from && bottom > y) {
        y = bottom;
        moved = true;
      }
    }
  }
  return y;
}

function runAbove(boxes: Box[], x1: number, x2: number, to: number, y: number) {
  for (let moved = true; moved; ) {
    moved = false;
    for (const box of boxes) {
      const top = box.y - LOOP_MARGIN;
      if (box.x < x2 && box.x + box.width > x1 && box.y < to && box.y + box.height > y && top < y) {
        y = top;
        moved = true;
      }
    }
  }
  return y;
}

export function verticalLoopPath(
  boxes: Box[],
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  lane = 0
) {
  const gutter = Math.max(RADIUS + 4, LOOP_GUTTER - lane * 12);
  const clearX = loopClearanceX(boxes, ty, sy, lane);
  const yb = runBelow(boxes, sx, clearX, sy, sy + gutter);
  const yt = runAbove(boxes, tx, clearX, ty, ty - gutter);
  const r = RADIUS;
  const path = [
    `M ${sx},${sy}`,
    `L ${sx},${yb - r} Q ${sx},${yb} ${sx + r},${yb}`,
    `L ${clearX - r},${yb} Q ${clearX},${yb} ${clearX},${yb - r}`,
    `L ${clearX},${yt + r} Q ${clearX},${yt} ${clearX - r},${yt}`,
    `L ${tx + r},${yt} Q ${tx},${yt} ${tx},${yt + r}`,
    `L ${tx},${ty}`,
  ].join(" ");
  const points = [
    [sx, sy],
    [sx, yb],
    [clearX, yb],
    [clearX, yt],
    [tx, yt],
    [tx, ty],
  ] as const;

  return { path, points };
}

function edgeLabel(edge: GraphEdge): string | undefined {
  const condition = edge.condition ? `[if ${edge.condition}]` : "";
  if (edge.kind === "jump") return condition ? `${condition} jump` : "jump";

  return [condition, edge.label].filter(Boolean).join(" ");
}

export function toFlow(
  graph: DialogueGraph,
  saved: Map<string, { x: number; y: number }> = new Map(),
  vertical = false,
  rotateLabels = false
) {
  const backEdges = findBackEdges(graph);
  const auto = layout(graph, backEdges);
  const starts = startNodeIds(graph);
  const ends = new Set(graph.end_nodes);
  const rows = vertical ? verticalLayout(auto) : null;

  const exits = new Map<string, { choices: number; jumps: number }>();
  for (const edge of graph.edges) {
    const count = exits.get(edge.source) ?? { choices: 0, jumps: 0 };
    if (edge.kind === "choice") count.choices++; else count.jumps++;
    exits.set(edge.source, count);
  }
  const nodes: FlowNode[] = graph.nodes.map((node) => {
    const position = auto.get(node.id)!;
    return {
      id: node.id,
      type: "dialogue",
      // Saved positions take priority; auto-layout fills nodes without one.
      position:
        saved.get(node.id) ??
        rows?.get(node.id) ?? { x: position.x, y: position.y },
      data: {
        ...node,
        is_start: starts.has(node.id),
        is_end: ends.has(node.id),
        exits: exits.get(node.id),
      },
      style: { width: NODE_W, height: nodeHeight(node) },
    };
  });

  let lane = 0;
  const edges: FlowEdge[] = graph.edges.map((edge) => {
    const isBackEdge = backEdges.has(edge.id);
    const count = exits.get(edge.source)!;
    const style = edgeStyle(edge, count.choices + count.jumps);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: "out",
      targetHandle: "in",
      type: isBackEdge ? "loop" : "default",
      label: edgeLabel(edge),
      style: { ...style },
      markerEnd: { type: "arrowclosed", color: style.stroke },
      data: {
        kind: edge.kind,
        condition: edge.condition,
        backEdge: isBackEdge,
        lane: isBackEdge ? lane++ : 0,
        rotateLabels,
        vertical,
      },
    };
  });

  return { nodes, edges };
}
