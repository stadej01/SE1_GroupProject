import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { test } from "node:test";
import { locateNode } from "./graphEdits";
import { patchNodeSource } from "./patchNode";

function runPython(check: string, input: unknown) {
  const backend = fileURLToPath(new URL("../../../backend", import.meta.url));
  execFileSync(process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3"), ["-B", "-c", check],
    { cwd: backend, input: JSON.stringify(input), encoding: "utf8" });
}

function edit(source: string, id: string, speaker: string, text?: string, fields: Record<string, string> = {}, metadata: Record<string, string> = {}) {
  const span = locateNode(source, id);
  const node = { id, preview: "", category: null, color: null, metadata, ...span };
  const dialogue = text ?? span.dialogue_lines!.map(line => line.text).join("\n");
  return patchNodeSource(source, node, { speaker, ...fields }, dialogue);
}

test("renaming the merchant preserves the order and line IDs of the playable script", () => {
  const source = readFileSync(new URL("../../../fixtures/merchant.md", import.meta.url), "utf8");
  const id = "Node_Merchant_Greeting";
  const edited = edit(source, id, "Shopkeeper");
  const span = locateNode(source, id);
  const expected = source.split("\n").map((line, i) =>
    i >= span.source_line && i < span.source_end_line ? line.replace(/^Merchant:/, "Shopkeeper:") : line);
  assert.equal(edited, expected.join("\n"));
});

test("adding and deleting dialogue preserves the IDs of unchanged lines around an instruction", () => {
  const source = '# A\n@audience: Player\nG: First <!-- #line:first -->\n[set: coins = 1]\nG: Last <!-- #line:last -->\n* "Finish" -> B\n# B\nG: End';
  const added = edit(source, "A", "G", "First\nMiddle\nLast", { audience: "Party" });
  assert.equal(added, source.replace("@audience: Player", "@audience: Party").replace("G: Last", "G: Middle\nG: Last"));
  assert.equal(edit(added, "A", "G", "First\nLast", { audience: "Party" }), source.replace("@audience: Player", "@audience: Party"));
});

test("editing English dialogue leaves the Python parser's control flow and line identities intact", () => {
  const samples = fc.sample(fc.record({
    speaker: fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{0,15}$/),
    instructions: fc.array(fc.constantFrom("set", "jump", "comment", "space"), { minLength: 1, maxLength: 15 }),
  }), { seed: 20261203, numRuns: 100 });
  const cases = samples.map(({ speaker, instructions }) => {
    const lines = ["<!-- start: A -->", "[var: global integer count = 0]", "# A"];
    for (const [i, instruction] of instructions.entries()) {
      lines.push(`Writer: Line ${i} <!-- #line:id_${i} -->`);
      const source = { set: "[set: count = count + 1]", jump: "[if count > 3] <<jump: B>>", comment: "<!-- review -->", space: "" };
      lines.push(source[instruction]);
    }
    lines.push('* "Next" -> B <!-- #line:reply -->', "# B", "Writer: Done");
    const original = lines.join("\n");
    return [original, edit(original, "A", speaker, instructions.map((_, i) => `New ${i}`).join("\n")), speaker];
  });
  // Batch the actual project parser in one process; its dependencies are all stdlib.
  const check = `
import json, sys
from dialogue_graph import parse_markdown_to_ast, build_graph
for i, (old, new, speaker) in enumerate(json.load(sys.stdin)):
    before = parse_markdown_to_ast(old)
    after = parse_markdown_to_ast(new)
    build_graph(after)
    expected = before["nodes"][0]["sequence"]
    n = 0
    for item in expected:
        if item["type"] == "dialogue":
            item.update(speaker=speaker, text=f"New {n}")
            n += 1
    assert after["nodes"][0]["sequence"] == expected, (i, old, new)
    assert after["nodes"][0]["choices"] == before["nodes"][0]["choices"], (i, old, new)
    assert after["nodes"][1:] == before["nodes"][1:], (i, old, new)
`;
  runPython(check, cases);
});

test("the node editor rejects edits to mixed-speaker dialogue", () => {
  const source = '# A\n@audience: Player\nAda: Hello <!-- #line:a -->\n[set: coins = 1]\nBen: Goodbye <!-- #line:b -->';
  assert.throws(() => edit(source, "A", "Ada", undefined, { audience: "Party" }), /line 5 uses "Ben"/);
  assert.throws(() => edit(source, "A", "Author"), /line 5 uses "Ben"/);
});

test("renaming a speaker preserves a bare jump and updates declared speaker metadata", () => {
  const source = "# A\n@speaker: Ada\nAda: Hello\njump: B\nAda: Goodbye\n# B\nBen: Welcome";
  assert.equal(edit(source, "A", "Guide", undefined, {}, { speaker: "Ada" }), source.replaceAll("Ada", "Guide"));
  assert.throws(() => edit(source, "A", "Guide", undefined, {}, { speaker: "Ben" }), /Make the declared speaker match "Ada"/);
});

test("editing or removing metadata works for both field lines and legacy comments", () => {
  const formats = [
    "@audience: Player", "<!-- audience: Player -->",
    "<!-- audience: Player, category: shop -->",
    "@audience: Previous\n<!-- audience: Player -->",
    "<!-- audience: Previous -->\n@audience: Player",
  ];
  const left = "# Outside\nHost: Welcome.\n# A\n";
  const right = "\n<!-- REVIEW (Cal): Keep this, punctuation and all. -->\nAva: Hi <!-- #line:a -->\n# B\nBen: Bye.";
  const cases = formats.flatMap(format => ["Party members", ""].map(audience => {
    const source = left + format + "\n@color: blue" + right;
    const original: Record<string, string> = { audience: "Player", color: "blue" };
    if (format.includes("category")) original.category = "shop";
    const requested = { ...original, audience };
    const result = edit(source, "A", "Ava", undefined, requested, original);
    assert.ok(result.startsWith(left));
    assert.ok(result.endsWith(right));
    const expected = Object.fromEntries(Object.entries(requested).filter(([, value]) => value));
    return [source, result, expected];
  }));
  runPython(`
import json, sys
from dialogue_graph import parse_markdown_to_ast, build_graph
for old, new, expected in json.load(sys.stdin):
    ast = parse_markdown_to_ast(new)
    build_graph(ast)
    assert ast['nodes'][1]['metadata'] == expected, (old, new, expected, ast['nodes'][1]['metadata'])
`, cases);
});
