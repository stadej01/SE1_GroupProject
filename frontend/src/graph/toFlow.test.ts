import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { DialogueGraph } from "./contract";
import {
  NODE_H,
  NODE_W,
  findBackEdges,
  layout,
  loopClearance,
  loopPath,
  nodeHeight,
  toFlow,
} from "./toFlow";

// Use the same JSON fixture as the Python parser tests.
const graph: DialogueGraph = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/merchant.graph.json", import.meta.url),
    "utf8"
  )
);

const { nodes, edges } = toFlow(graph);
const edge = (id: string) => edges.find((e) => e.id === id)!;


test("US-29 AC1: choice and jump strokes distinguish paths and mid-dialogue exits", () => {
  const fromGreeting = edges.filter(
    (e) => e.source === "Node_Merchant_Greeting"
  );

  const jumps = fromGreeting.filter((e) => e.data.kind === "jump");
  const choices = fromGreeting.filter((e) => e.data.kind === "choice");

  assert.equal(jumps.length, 1);
  assert.equal(choices.length, 4);

  for (const e of jumps) {
    assert.equal(e.style.stroke, "#b7791f");
    assert.equal(e.style.strokeWidth, 2.6);
    assert.ok(e.style.strokeDasharray, `${e.id} should be dotted`);
  }
  for (const e of choices) {
    assert.equal(e.style.stroke, "#344454");
    assert.equal(e.style.strokeWidth, 1.6);
    assert.equal(e.style.strokeDasharray, undefined);
  }
  const ending = edge("Node_Merchant_Annoyed:jump:0");
  assert.equal(ending.style.stroke, "#b7791f");
  assert.equal(ending.style.strokeDasharray, undefined);
});

test("US-29 AC1: a mid-dialogue jump that is the node's only exit still renders dotted", () => {
  const only: DialogueGraph = {
    snapshot_id: "only-exit",
    start_nodes: ["A"],
    end_nodes: [],
    diagnostics: [],
    nodes: ["A", "B"].map((id, i) => ({
      id,
      category: null,
      color: null,
      preview: "",
      source_line: i + 1,
      source_end_line: i + 1,
    })),
    edges: [{
      id: "A:jump:0",
      source: "A",
      target: "B",
      kind: "jump",
      label: null,
      condition: "x > 1",
      source_line: 2,
      ends_node: false,
    }],
  };

  assert.ok(toFlow(only).edges[0].style.strokeDasharray, "a jump with content after it is dotted");

  // The same jump at the end of its node is solid.
  const ending = { ...only, edges: [{ ...only.edges[0], ends_node: true }] };
  assert.equal(toFlow(ending).edges[0].style.strokeDasharray, undefined);
});


test("US-29 AC1: connection labels retain choice text and conditions", () => {
  assert.equal(
    edge("Node_Merchant_Greeting:jump:0").label,
    "[if talk_count > 5] jump"
  );

  assert.match(
    edge("Node_Merchant_Greeting:choice:0").label!,
    /^\[if gold >= 50\] I'll buy/
  );
});


test("US-29 AC2: backward links and self-loops are detected", () => {
  assert.deepEqual([...findBackEdges(graph)].sort(), [
    "Node_Browse_Shop:choice:0",
    "Node_Browse_Shop:choice:1",
    "Node_Hand_In_Quest:jump:0",
  ]);
});


test("US-29 AC2: loop connections use the curved edge type", () => {
  const loop = edge("Node_Hand_In_Quest:jump:0");

  assert.equal(loop.type, "loop");

  assert.equal(
    edge("Node_Merchant_Greeting:choice:0").type,
    "default"
  );
});


test("US-29 AC2: loop paths avoid overlapping dialogue nodes", () => {
  // Use each node's calculated dimensions, including longer dialogue.
  const boxes = new Map(
    nodes.map((n) => [
      n.id,
      {
        ...n.position,
        width: n.style.width,
        height: n.style.height,
      },
    ])
  );

  const loops = edges.filter((e) => e.data.backEdge);
  assert.equal(loops.length, 3);

  for (const e of loops) {
    const s = boxes.get(e.source)!;
    const t = boxes.get(e.target)!;

    const [sx, sy] = [s.x + s.width, s.y + s.height / 2];
    const [tx, ty] = [t.x, t.y + t.height / 2];

    const { points } = loopPath(
      sx,
      sy,
      tx,
      ty,
      loopClearance(boxes.values(), tx, sx, e.data.lane),
      e.data.lane
    );

    // Sample the segments to check for node intersections.
    for (let i = 0; i < points.length - 1; i++) {
      const [[x1, y1], [x2, y2]] = [points[i], points[i + 1]];

      for (let k = 1; k < 50; k++) {
        const px = x1 + ((x2 - x1) * k) / 50;
        const py = y1 + ((y2 - y1) * k) / 50;

        for (const [id, b] of boxes) {
          const inside =
            px > b.x &&
            px < b.x + b.width &&
            py > b.y &&
            py < b.y + b.height;

          assert.ok(
            !inside,
            `${e.id} crosses ${id} at (${px.toFixed(0)}, ${py.toFixed(0)})`
          );
        }
      }
    }
  }
});


test("saved positions override auto-layout", () => {
  const { nodes: placed } = toFlow(
    graph,
    new Map([["Node_Exit", { x: 5, y: 7 }]])
  );

  assert.deepEqual(
    placed.find((n) => n.id === "Node_Exit")!.position,
    { x: 5, y: 7 }
  );
});

test("the designated starting node is marked in the graph", () => {
  const { nodes: mapped } = toFlow(graph);

  assert.deepEqual(
    mapped.filter((n) => n.data.is_start).map((n) => n.id),
    graph.start_nodes
  );
});

test("multiple conversation entry nodes are all marked", () => {
  const startNodes = ["Node_Merchant_Greeting", "Node_Exit"];
  const { nodes: mapped } = toFlow({ ...graph, start_nodes: startNodes });

  assert.deepEqual(
    mapped.filter((n) => n.data.is_start).map((n) => n.id),
    startNodes
  );
});

test("designated end nodes are marked in the graph", () => {
  const endNodes = ["Node_Exit"];
  const { nodes: mapped } = toFlow({ ...graph, end_nodes: endNodes });

  assert.deepEqual(
    mapped.filter((node) => node.data.is_end).map((node) => node.id),
    endNodes
  );
});


test("disconnected components and isolated nodes are retained", () => {
  const isolated: DialogueGraph = { ...graph, edges: [] };

  assert.equal(
    toFlow(isolated).nodes.length,
    graph.nodes.length
  );

  assert.equal(findBackEdges(isolated).size, 0);
});

test("node height reserves space for long dialogue that wraps in the graph", () => {
  const longText = "A".repeat(80);
  const longNode = {
    ...graph.nodes[0],
    dialogue_lines: [
      { speaker: "Narrator", text: longText, source_line: 1 },
    ],
  };

  assert.ok(nodeHeight(longNode) > NODE_H);

  const overlapGraph: DialogueGraph = {
    ...graph,
    nodes: [
      longNode,
      {
        ...longNode,
        id: "another",
        dialogue_lines: [
          { speaker: "Narrator", text: `Narrator: ${longText}`, source_line: 2 },
        ],
      },
    ],
    edges: [],
    start_nodes: [],
    end_nodes: [],
  };
  const boxes = layout(overlapGraph, new Set());
  const first = boxes.get(longNode.id)!;
  const second = boxes.get("another")!;

  assert.ok(
    second.y >= first.y + first.height,
    "wrapped dialogue nodes must not overlap"
  );
});


test("many loop lanes remain outside a self-loop's node", () => {
  for (let lane = 0; lane < 25; lane++) {
    const { points } = loopPath(
      NODE_W,
      NODE_H / 2,
      0,
      NODE_H / 2,
      NODE_H + 30 + lane * 16,
      lane
    );

    assert.ok(points[1][0] > NODE_W);
    assert.ok(points[3][0] < 0);
  }
});


test("a 12,000-node conversation maps without recursion overflow", () => {
  const large: DialogueGraph = {
    snapshot_id: "large",
    start_nodes: ["0"],
    end_nodes: [],
    diagnostics: [],
    nodes: Array.from({ length: 12_000 }, (_, i) => ({
      id: String(i),
      category: null,
      color: null,
      preview: "",
      source_line: i + 1,
      source_end_line: i + 1,
    })),
    edges: Array.from({ length: 11_999 }, (_, i) => ({
      id: `edge-${i}`,
      source: String(i),
      target: String(i + 1),
      kind: "jump",
      condition: null,
      label: null,
      source_line: i + 1,
      ends_node: true,
    })),
  };

  const mapped = toFlow(large);

  assert.equal(mapped.nodes.length, 12_000);
  assert.ok(
    mapped.nodes.at(-1)!.position.x > mapped.nodes[0].position.x
  );
});

test("a node's loop to itself hugs the node once neighbours are out of the way", async () => {
  const { selfLoopObstacles, loopClearance, LOOP_MARGIN } = await import("./toFlow");
  const own = { x: 0, y: 0, width: 240, height: 96 };
  const close = { x: 0, y: 96 + 48, width: 240, height: 96 };      // stacked by the layout
  const far = { x: 0, y: 96 + 200, width: 240, height: 96 };       // dragged well clear
  const aside = { x: 400, y: 120, width: 240, height: 96 };        // another column
  // A neighbour too close for the loop and its label: route below it, as before.
  assert.deepEqual(selfLoopObstacles([own, close, aside], own, false), [own, close]);
  // A distant neighbour or one in another column does not pull the loop away from its node.
  const alone = selfLoopObstacles([own, far, aside], own, false);
  assert.deepEqual(alone, [own]);
  assert.equal(loopClearance(alone, own.x, own.x + own.width), own.y + own.height + LOOP_MARGIN);
  // Moving the node moves the loop by the same amount.
  const moved = { ...own, y: own.y - 81 };
  assert.equal(loopClearance(selfLoopObstacles([moved, far], moved, false), moved.x, moved.x + moved.width),
    moved.y + moved.height + LOOP_MARGIN);
});
