import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { analyzeLine, paintedSegments } from "./highlight";
import { groupMatches, indexOfMatch, referenceCounts, rowKey, snippetWindow, matchLocation, searchDialogue } from "./search";

test("literal search returns each occurrence with its source spelling and column", () => {
  const text = "<!-- outside -->\n# Shop\nGuide: 🌙 [gold] and [GOLD]";
  const hits = searchDialogue(text, null, "[gold]");
  assert.deepEqual(hits.map(hit => [hit.node, matchLocation(hit), hit.text.slice(hit.start, hit.end)]), [
    ["Shop", "Ln 3, Col 10", "[gold]"], ["Shop", "Ln 3, Col 21", "[GOLD]"],
  ]);
  assert.equal(searchDialogue(text, null, "outside")[0].node, "");
  assert.deepEqual(searchDialogue(text, null, "   "), []);
});

test("pending graph edits add only unrepresented occurrences, including in a rewritten field", () => {
  const source = "# A\nM: gold\nM: gold\n# B\nM: amber";
  const pending = "# A\n@category: shop\nM: gold ledger GOLD\nM: gold\n# B\nM: jade";
  const hits = searchDialogue(source, pending, "gold");
  assert.equal(hits.length, 3);
  assert.deepEqual(hits.map(hit => hit.line), [2, 3, null]);
  assert.ok(hits.every(hit => hit.inGraph));
  assert.equal(searchDialogue(source, pending, "amber")[0].inGraph, false);
  assert.equal(matchLocation(searchDialogue(source, pending, "jade")[0]), "Graph only");
  assert.equal(searchDialogue(pending, null, "jade")[0].line, 6);
});

const merchant = readFileSync(new URL("../../../fixtures/merchant.md", import.meta.url), "utf8");
const find = (term: string) => searchDialogue(merchant, null, term);

test("merchant searches classify the matched part of each Markdown line", () => {
  const cases = [
    ["Node_Merchant_Annoyed", "[if talk_count", "Nodes"],
    ["Node_Merchant_Annoyed", "# Node_Merchant_Annoyed", "Nodes"],
    ["Node_Buy_Dagger", "#line:chc_mrc_001", "Nodes"],
    ["Node_Merchant_Greeting", "<!-- start:", "Nodes"],
    ["Node_Exit", "<!-- end:", "Nodes"],
    ["gold", "[set: gold", "Variables"], ["jump", "[if talk_count", "Variables"],
    ["talk_count", "[if talk_count", "Variables"], ["REVIEW", "<!-- REVIEW", "Dialogue"],
    ["shop,", "color: blue", "Dialogue"], ["welcome", "#line:dlg_mrc_001", "Dialogue"],
    ["Merchant:", "#line:dlg_mrc_001", "Dialogue"], ["dlg_mrc_001", "#line:dlg_mrc_001", "Dialogue"],
    ["chc_mrc_001", "#line:chc_mrc_001", "Dialogue"],
  ] as const;
  const lines = merchant.split("\n");
  for (const [term, anchor, kind] of cases) {
    const line = lines.findIndex(text => text.includes(anchor)) + 1;
    assert.ok(line > 0, anchor);
    assert.equal(find(term).find(hit => hit.line === line)?.kind, kind, term + " on " + anchor);
  }
  assert.deepEqual(find("gold").filter(hit => hit.text.includes("#line:chc_mrc_001")).map(hit => hit.kind), ["Variables", "Choices"]);
  assert.equal(find("Node_Merchant_Greeting")[0].node, "Node_Merchant_Greeting");
  assert.equal(find("Node_Exit").find(hit => hit.text.startsWith("<!-- end:"))?.node, "Node_Exit");
  assert.equal(searchDialogue(merchant, null, "Gold", true).length, 1);
});

test("group order and one row per line per kind retain every occurrence", () => {
  const groups = groupMatches(find("gold"));
  assert.deepEqual(groups.map(g => [g.kind, g.rows.map(row => row.length)]), [["Choices", [1]], ["Variables", [1, 2]]]);
  assert.deepEqual(groupMatches(find("o")).map(g => g.kind), ["Dialogue", "Choices", "Variables", "Nodes"]);
  const pending = "# A\nM: gold gold\nM: gold gold";
  const graph = groupMatches(searchDialogue("# A", pending, "gold"))[0];
  assert.deepEqual(graph.rows.map(r => r.length), [2, 2]);
});

test("merchant references count every incoming choice, jump and start directive, excluding headings", () => {
  assert.deepEqual(Object.fromEntries(referenceCounts(merchant)), {
    Node_Merchant_Greeting: 3, Node_Merchant_Annoyed: 1, Node_Buy_Dagger: 1,
    Node_Hand_In_Quest: 1, Node_Browse_Shop: 3, Node_Exit: 3,
  });
});

test("the snippet window contains the focused occurrence, even at the end of a long line", () => {
  const h = find("Gold").find(h => h.kind === "Choices")!;
  const w = snippetWindow(h, 14);
  assert.ok(w.prefix && w.from <= h.start && w.to >= h.end);
  assert.ok(!h.text.slice(w.from, w.to).includes("->"));
  const long = searchDialogue("# A\nM: " + "x".repeat(140), null, "x".repeat(80))[0];
  assert.equal(snippetWindow(long, 20).to - snippetWindow(long, 20).from, 80);
});

test("GitHub Light token boundaries preserve merchant Markdown, comments and match offsets", () => {
  const [v, h] = find("gold");
  const parts = paintedSegments(h.text, [h, v], h);
  assert.equal(parts.map(p => p.text).join(""), h.text);
  for (const [word, color] of [["*", "variable"], ["if", "keyword"], ["gold", "variable"], ["50", "number"], ["->", "keyword"], ["Node_Buy_Dagger", "node"]])
    assert.ok(parts.some(p => p.text === word && p.color === "tok-" + color), word);
  assert.equal(parts.find(p => p.current)?.color, "tok-choice");
  const comment = parts.find(p => p.text === "<!-- #line:chc_mrc_001 -->");
  assert.equal(comment?.color, "tok-comment");
  const jump = analyzeLine(find("jump").find(h => h.text.includes("[if talk_count"))!.text);
  assert.equal(jump.reference, "Node_Merchant_Annoyed");
  assert.equal(analyzeLine(find("welcome")[0].text).speaker, "Merchant");
});

test("a quoted choice can contain comment delimiters and an arrow without creating another reference", () => {
  const text = '# A\n* "Look <!-- here --> and -> there" -> B <!-- #line:x -->';
  assert.deepEqual(Object.fromEntries(referenceCounts(text)), { B: 1 });
  assert.equal(searchDialogue(text, null, "here")[0].kind, "Choices");
  assert.equal(searchDialogue(text, null, "#line:x")[0].kind, "Dialogue");
});

test("the selected match keeps its place when results are rebuilt, and through Parse", () => {
  const source = "# A\nM: gold\nM: gold";
  const [, second] = searchDialogue(source, null, "gold");
  assert.equal(indexOfMatch(searchDialogue(source, null, "gold"), second), 1);
  assert.equal(indexOfMatch(searchDialogue(source, null, "gold"), null), 0);
  assert.equal(indexOfMatch(searchDialogue(source, null, "silver"), second), 0);

  const pending = "# A\nM: gold\nM: gold\nM: gold ledger";
  const before = searchDialogue(source, pending, "gold");
  const graphOnly = before.find(hit => hit.line === null)!;
  assert.equal(rowKey(graphOnly), "g4");
  const after = searchDialogue(pending, null, "gold");
  assert.equal(after[indexOfMatch(after, graphOnly)].line, 4);
  assert.equal(rowKey(after[indexOfMatch(after, graphOnly)]), "4");

  const moved = searchDialogue("# A\n@category: shop\nM: gold\nM: gold", null, "gold");
  assert.equal(indexOfMatch(moved, second), 0);
});
