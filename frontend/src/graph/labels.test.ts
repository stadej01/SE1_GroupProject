import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { DialogueGraph } from "./contract";
import { toFlow, type Box } from "./toFlow";
import { BESIDE_GAP, bezierPoint, graphBounds, labelMaxWidth, labelSize, labelSpots, placeLabels } from "./labels";

const graph: DialogueGraph = JSON.parse(
  readFileSync(new URL("../../../fixtures/merchant.graph.json", import.meta.url), "utf8")
);

const touches = (a: Box, b: Box) =>
  a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

function placed(vertical: boolean, rotated: boolean, currentChoice?: string) {
  const flow = toFlow(graph, new Map(), vertical, rotated);
  const boxes = new Map(flow.nodes.map((n) => [n.id, { ...n.position, width: n.style.width, height: n.style.height }]));
  const links = flow.edges.map((e) => ({
    id: e.id, source: e.source, target: e.target, loop: e.type === "loop", lane: e.data.lane, label: e.label ?? "",
  }));
  const spots = labelSpots(boxes, links, vertical, rotated);
  const placements = placeLabels([...boxes.values()], spots, currentChoice);
  const labels = spots.map(({ id }) => ({ id, ...placements.get(id)! }));
  return { boxes, spots, bounds: graphBounds(boxes, links, vertical, placements), labels };
}

test("a matching choice stays beside the centered source without covering the earlier jump", () => {
  const id = "Node_Merchant_Greeting:choice:0";
  const { boxes, spots, labels } = placed(false, false, id);
  const source = boxes.get("Node_Merchant_Greeting")!;
  const choice = labels.find(label => label.id === id)!;
  const point = spots.find(spot => spot.id === id)!.at(choice.step);
  assert.equal(choice.box.x, source.x + source.width + BESIDE_GAP);
  assert.ok(point.x >= choice.box.x && point.x <= choice.box.x + choice.box.width);
  for (const label of labels) {
    if (label.id !== id) assert.ok(!touches(choice.box, label.box), label.id);
  }
});

test("a label's point follows React Flow's curve from one handle to the other", () => {
  assert.deepEqual(bezierPoint(0, 0, 200, 100, false, 0), { x: 0, y: 0 });
  assert.deepEqual(bezierPoint(0, 0, 200, 100, false, 1), { x: 200, y: 100 });
  assert.deepEqual(bezierPoint(0, 0, 200, 100, false, 0.5), { x: 100, y: 50 });
  const early = bezierPoint(0, 0, 200, 300, true, 0.1);
  assert.ok(early.x < 10 && early.y > 30);
});

test("long text wraps to fit the gap between columns, and turned text swaps its sides", () => {
  assert.equal(labelMaxWidth(false, false), 108);
  assert.equal(labelMaxWidth(true, false), 180);
  assert.equal(labelMaxWidth(true, true), 108);
  const text = "[if has_stolen_amulet == true] I found your missing amulet!";
  const flat = labelSize(text, false, 104);
  assert.equal(flat.width, labelSize("has_stolen_amulet").width);
  assert.equal(labelSize("has_stolen_amulet", false, 60).height, labelSize("jump").height);
  assert.ok(flat.height > 40);
  assert.deepEqual(labelSize(text, true, 104), { width: flat.height, height: flat.width });
  assert.equal(labelSize("jump").width < 50, true);
});

test("US-32: a condition takes its own line above a rule", () => {
  const plain = labelSize("jump");
  const conditional = labelSize("[if x] jump");
  assert.equal(conditional.height, plain.height + 14.5 + 5);
  assert.equal(labelSize("[if x]").height, plain.height);
});

test("text beside a vertical loop starts right of its line, clear of the nodes", () => {
  const flow = toFlow(graph, new Map(), true);
  const { boxes, spots, labels } = placed(true, false);
  const besides = spots.filter((item) => item.beside);
  assert.ok(besides.length > 0);
  for (const spot of besides) {
    const edge = flow.edges.find((item) => item.id === spot.id)!;
    const ends = [boxes.get(edge.source)!, boxes.get(edge.target)!];
    const label = labels.find((item) => item.id === spot.id)!;
    assert.ok(ends.every((box) => label.box.x > box.x + box.width), `${spot.id} starts at ${label.box.x}`);
  }
});

test("fitting the view covers the loops and labels that sit outside the nodes", () => {
  for (const vertical of [false, true]) {
    for (const rotated of [false, true]) {
      const { boxes, bounds, labels } = placed(vertical, rotated);
      const nodes = [...boxes.values()];
      const inside = (box: Box) =>
        box.x >= bounds.x && box.y >= bounds.y &&
        box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= bounds.y + bounds.height;
      for (const box of [...nodes, ...labels.map((label) => label.box)]) assert.ok(inside(box));
      if (vertical) assert.ok(bounds.x + bounds.width > Math.max(...nodes.map((n) => n.x + n.width)) + 20);
      else assert.ok(bounds.y + bounds.height > Math.max(...nodes.map((n) => n.y + n.height)) + 20);
    }
  }
});

test("large graphs keep placing colliding labels along their links", () => {
  const spots = Array.from({ length: 450 }, (_, i) => ({
    id: String(i), text: "Choice", rotated: false, maxWidth: 108, beside: false,
    at: (t: number) => ({ x: Math.floor(i / 2) * 480 + t * 400, y: 0 }),
  }));
  const placements = placeLabels([], spots);
  for (let i = 0; i < spots.length; i += 2) {
    const a = spots[i], b = spots[i + 1];
    assert.ok(!touches(placements.get(a.id)!.box, placements.get(b.id)!.box));
  }
});
