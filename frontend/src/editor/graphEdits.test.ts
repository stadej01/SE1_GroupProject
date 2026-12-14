import { test } from "node:test";
import assert from "node:assert/strict";
import { appendConnection, appendNode, removeConnection, setEndNodes, setStartNodes } from "./graphEdits";

test("removes a bare conditional `jump:` connection like an angled one", () => {
  const source = "# A\nNarrator: Hi.\n[if talk_count > 5] jump: B\n# B\nNarrator: Bye.\n";
  const updated = removeConnection(source, {
    id: "A:jump:0", source: "A", target: "B", kind: "jump",
    label: null, condition: "talk_count > 5", source_line: 3,
  });
  assert.equal(updated, "# A\nNarrator: Hi.\n# B\nNarrator: Bye.\n");
});

test("appends an isolated node with its requested ID", () => {
  const updated = appendNode("# A\nNarrator: Hello.\n", "B", "Narrator", "Goodbye.");
  assert.match(updated, /# B\nNarrator: Goodbye\.\n$/);
  assert.doesNotMatch(updated, /(?:->|<<jump:)/);
});

test("sets multiple starting node directives and can clear them", () => {
  const source = "# A\nNarrator: Hello.\n\n# B\nNarrator: Goodbye.\n";
  const started = setStartNodes(source, ["B", "A"]);
  assert.equal(started, "<!-- start: B -->\n<!-- start: A -->\n" + source);
  assert.equal(setStartNodes(started, ["A"]), "<!-- start: A -->\n" + source);
  assert.equal(setStartNodes(started, []), source);
});

test("rejects a start ID that is not a node in the draft", () => {
  assert.throws(() => setStartNodes("# A\n", ["Missing"]), /does not exist/);
});

test("sets multiple end-node directives, preserves starts, and can clear them", () => {
  const source = "<!-- start: A -->\n# A\nNarrator: Hello.\n\n# B\nNarrator: Goodbye.\n";
  const ended = setEndNodes(source, ["B", "A"]);
  assert.equal(ended, "<!-- end: B -->\n<!-- end: A -->\n" + source);
  assert.equal(setEndNodes(ended, ["A"]), "<!-- end: A -->\n" + source);
  assert.equal(setEndNodes(ended, []), source);
});

test("rejects an end ID that is not a node in the draft", () => {
  assert.throws(() => setEndNodes("# A\n", ["Missing"]), /does not exist/);
});

test("places a mid-dialogue jump right after the chosen dialogue line", () => {
  const source = "# A\nNarrator: One.\nNarrator: Two.\n* \"Go\" -> B\n\n# B\nNarrator: Bye.\n";
  const updated = appendConnection(source, "A", "B", "jump", "", 2);
  assert.equal(updated, "# A\nNarrator: One.\n<<jump: B>>\nNarrator: Two.\n* \"Go\" -> B\n\n# B\nNarrator: Bye.\n");
});

test("rejects a mid-dialogue jump after a line that is not dialogue in the node", () => {
  const source = "# A\nNarrator: One.\n# B\nNarrator: Bye.\n";
  assert.throws(() => appendConnection(source, "A", "B", "jump", "", 4), /not a dialogue line of A/);
});
