import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import type { DialogueGraph, GraphEdge, GraphNode } from "../graph/contract";
import { cardField, searchOnGraph } from "./graphSearch";
import { searchDialogue } from "./search";

const fixture = (name: string) => readFileSync(new URL("../../../fixtures/" + name, import.meta.url), "utf8");
const merchant = fixture("merchant.md");
const merchantGraph: DialogueGraph = JSON.parse(fixture("merchant.graph.json"));

function graphOf(nodes: Partial<GraphNode>[], edges: Partial<GraphEdge>[] = []): DialogueGraph {
  return {
    snapshot_id: "test", start_nodes: [], end_nodes: [], diagnostics: [],
    nodes: nodes.map(node => ({ category: null, color: null, preview: "", source_line: 0, source_end_line: 0, ...node }) as GraphNode),
    edges: edges.map((edge, i) => ({ id: "e" + i, kind: "choice", label: null, condition: null, source_line: 0, ...edge }) as GraphEdge),
  };
}

test("merchant matches land on their cards, and a choice match on its connection", () => {
  const hits = searchDialogue(merchant, null, "gold");
  const choice = hits.find(hit => hit.kind === "Choices")!;
  const found = searchOnGraph({ current: choice, hits }, merchantGraph, merchant);
  assert.deepEqual([...found.byNode].map(([id, items]) => [id, items.length]), [["Node_Merchant_Greeting", 2], ["Node_Buy_Dagger", 2]]);
  assert.deepEqual([...found.byEdge].map(([id, items]) => [id, items.map(h => h.text.slice(h.start, h.end))]),
    [["Node_Merchant_Greeting:choice:0", ["Gold"]]]);
  assert.equal(found.current, choice);
  assert.equal(found.currentEdge, "Node_Merchant_Greeting:choice:0");
  assert.equal(found.graphOnly.size, 0);
  const variable = hits.find(hit => hit.kind === "Variables")!;
  assert.equal(searchOnGraph({ current: variable, hits }, merchantGraph, merchant).currentEdge, undefined);
});

test("identical choices pair with their connections in Markdown order", () => {
  const markdown = '# A\n* "Go" -> B\n* [if key] "Go" -> B\n* "Go" -> B\n# B\nM: hi';
  const graph = graphOf([{ id: "A" }, { id: "B" }], [
    { source: "A", target: "B", label: "Go" }, { source: "A", target: "B", label: "Go", condition: "key" },
    { source: "A", target: "B", label: "Go" }, { source: "A", target: "B", kind: "jump" },
  ]);
  const found = searchOnGraph({ current: null, hits: searchDialogue(markdown, null, "go") }, graph, markdown);
  assert.deepEqual([...found.byEdge].map(([id, items]) => [id, items[0].graphLine]), [["e0", 2], ["e1", 3], ["e2", 4]]);
});

test("unparsed graph edits show the graph's own lines and mark the nodes Parse will change", () => {
  const source = "# A\nM: gold\n# B\nM: amber";
  const pending = "# A\n@category: shop\nM: gold\nM: ledger\n# B\nM: jade";
  const graph = graphOf([{ id: "A" }, { id: "B" }]);
  const gold = searchDialogue(source, pending, "gold");
  const moved = searchOnGraph({ current: gold[0], hits: gold }, graph, pending);
  assert.equal(gold[0].line, 2);
  assert.equal(moved.byNode.get("A")![0].graphLine, 3);
  assert.equal(moved.current, moved.byNode.get("A")![0]);
  assert.equal(moved.graphOnly.size, 0);

  const ledger = searchDialogue(source, pending, "ledger");
  assert.deepEqual([...searchOnGraph({ current: ledger[0], hits: ledger }, graph, pending).graphOnly], ["A"]);

  const amber = searchDialogue(source, pending, "amber");
  const gone = searchOnGraph({ current: amber[0], hits: amber }, graph, pending);
  assert.equal(gone.byNode.size, 0);
  assert.equal(gone.current, null);
});

test("a match is marked in the card field that shows it, or in no field", () => {
  const markdown = '# Shop\n<!-- category: market, color: blue -->\nGuide: Buy a map\n[set: map = true]\n* "Leave" -> Shop';
  const node = graphOf([{ id: "Shop", category: "market", dialogue_lines: [{ speaker: "Guide", text: "Buy a map", source_line: 3 }] }]).nodes[0];
  const field = (term: string, line: number) => {
    const found = cardField(node, searchDialogue(markdown, null, term).find(hit => hit.line === line)!);
    return found && [found.field, found.start, found.end];
  };
  assert.deepEqual(field("Shop", 1), ["id", 0, 4]);
  assert.deepEqual(field("market", 2), ["category", 0, 6]);
  assert.deepEqual(field("Guide", 3), ["speaker-0", 0, 5]);
  assert.deepEqual(field("map", 3), ["speech-0", 6, 9]);
  assert.equal(field("blue", 2), null);
  assert.equal(field("map", 4), null);
  assert.equal(field("Shop", 5), null);
});
