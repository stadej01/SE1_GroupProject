import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addedLines, insertSnippet, lessonAnswer, lessonProgress, lessonStart, lessons, reference } from "./syntaxGuide";

const fixture = (file: string) =>
  readFileSync(new URL("../../../fixtures/" + file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

for (const [index, lesson] of lessons.entries()) {
  test(lesson.title + " starts unfinished and its answer meets every goal after parsing", () => {
    const answer = lessonAnswer(index);
    const start = lessonStart(index);
    assert.equal(start, index ? lessonAnswer(index - 1) : "");
    assert.equal(answer, fixture("tutorial/lesson-" + (index + 1) + ".md"));
    assert.ok(lessonProgress(index, start, true).slice(0, -1).every(goal => !goal.done));
    assert.ok(lessonProgress(index, answer, true).every(goal => goal.done));
    assert.equal(lessonProgress(index, answer, false).at(-1)?.done, false);
    for (const line of addedLines(index)) assert.ok(!start.split("\n").includes(answer.split("\n")[line - 1]));
  });
}

test("a writer can name the first node, and both spoken lines must be in the same node", () => {
  assert.ok(lessonProgress(0, "# 自定义\nGuard: One.\nGuard: Two.", true).every(goal => goal.done));
  assert.equal(lessonProgress(0, "# A\nGuard: One.\n# B\nGuard: Two.\njump: A", true)[1].done, false);
});

test("all reference samples are lines of the parser-tested reference script", () => {
  const lines = fixture("syntax-reference.md").split("\n");
  const entries = reference.flatMap(group => group.items);
  assert.equal(entries.length, 13);
  const samples = entries.flatMap(item => item.samples);
  assert.equal(samples.length, 15);
  for (const sample of samples) assert.ok(lines.includes(sample), sample);
});

test("insertion preserves the current line, following text, and trailing blank lines", () => {
  const cases: [string, number | null, boolean, string][] = [
    ["one\ntwo\n", 1, false, "one\nX\ntwo\n"],
    ["one\n\ntwo\n", 4, false, "one\nX\ntwo\n"],
    ["one\n", null, false, "one\nX\n"],
    ["one", null, false, "one\nX\n"],
    ["one\n\n", null, false, "one\n\nX\n"],
    ["\none\n", 2, true, "X\n\none\n"],
    ["", null, false, "X\n"],
  ];
  for (const [text, cursor, top, expected] of cases) {
    const result = insertSnippet(text, "X", cursor, top);
    assert.equal(result.text, expected);
    assert.equal(result.caret, expected.indexOf("X") + 1);
    assert.equal(result.line, expected.slice(0, result.caret).split("\n").length);
  }
});
