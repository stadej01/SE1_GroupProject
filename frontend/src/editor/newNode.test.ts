import { test } from "node:test";
import assert from "node:assert/strict";
import { validateChoiceText, validateNewNode } from "./newNode";
import { EXAMPLE_MARKDOWN, canInsertExample, lineCountLabel } from "./example";
import { appendNode } from "./graphEdits";

test("a new node needs a unique ID, a speaker, and a line", () => {
  assert.deepEqual(validateNewNode({ id: "Node_Bell", speaker: "Narrator", line: "The bell rings." }, ["Node_Shop"]), {});
  assert.equal(validateNewNode({ id: "", speaker: "Narrator", line: "x" }, []).id, "Enter a node ID.");
  assert.equal(validateNewNode({ id: "Node Bell", speaker: "Narrator", line: "x" }, []).id, "Use only letters, numbers, and underscores.");
  assert.equal(validateNewNode({ id: "Node_Shop", speaker: "Narrator", line: "x" }, ["Node_Shop"]).id, "Node_Shop is already used. Choose another ID.");
  assert.ok(validateNewNode({ id: "A", speaker: "<b>", line: "x" }, []).speaker);
  assert.equal(validateNewNode({ id: "A", speaker: "Narrator", line: "  " }, []).line, "Enter the first line of dialogue.");
});

test("choice text is required for a choice and may not hold quotation marks", () => {
  assert.equal(validateChoiceText("jump", ""), "");
  assert.equal(validateChoiceText("choice", " "), "Enter the text the player chooses.");
  assert.equal(validateChoiceText("choice", 'Say "hi"'), "Leave out quotation marks.");
  assert.equal(validateChoiceText("choice", "Continue"), "");
});

test("the example goes only into an empty project without pending graph edits", () => {
  assert.equal(canInsertExample("", null), true);
  assert.equal(canInsertExample("  \n", null), true);
  assert.equal(canInsertExample("# A", null), false);
  assert.equal(canInsertExample("", "# A\nNarrator: hi\n"), false);
  assert.match(EXAMPLE_MARKDOWN, /^<!-- start: Node_Greeting -->/);
});

test("line counts use the singular for one line", () => {
  assert.equal(lineCountLabel(1), "1 line");
  assert.equal(lineCountLabel(13), "13 lines");
});

test("the first node of an empty project starts at the top", () => {
  assert.equal(appendNode("", "A", "Narrator", "Hello."), "# A\nNarrator: Hello.\n");
  assert.equal(appendNode("# A\nNarrator: Hello.\n", "B", "Narrator", "Hi."), "# A\nNarrator: Hello.\n\n# B\nNarrator: Hi.\n");
});
