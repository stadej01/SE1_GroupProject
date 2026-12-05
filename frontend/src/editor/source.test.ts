import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { diagnosticLines, sourceRange } from "./source";

test("node span includes its content but not the following node", () => {
  const source = "# A\nNarrator: Hello\n\n# B\nNarrator: Goodbye";
  const { start, end } = sourceRange(source, 1, 3);
  assert.equal(source.slice(start, end), "# A\nNarrator: Hello\n");
});
test("offsets match textarea UTF-16 positions after emoji", () => {
  const source = "Narrator: Hello 🌍\n# B\nNarrator: Bye";
  const { start, end } = sourceRange(source, 2, 3);
  assert.equal(source.slice(start, end), "# B\nNarrator: Bye");
});
test("a line diagnostic selects only the offending line", () => {
  const source = "# A\n???\n";
  const { start, end } = sourceRange(source, 2);
  assert.equal(source.slice(start, end), "???");
});

test("per-line severity survives reordering, duplication and unlocated diagnostics", () => {
  const issue = fc.record({
    line: fc.option(fc.integer({min: 1, max: 16})),
    severity: fc.constantFrom("warning" as const, "error" as const),
    message: fc.string({maxLength: 8}),
  });
  fc.assert(fc.property(fc.array(issue, {maxLength: 48}), issues => {
    const markers = diagnosticLines(issues);
    assert.deepEqual(markers, diagnosticLines([...issues].reverse().concat(issues)));
    for (let line = 1; line <= 16; line++) {
      const reported = issues.filter(issue => issue.line === line);
      const expected = reported.some(issue => issue.severity === "error") ? "error" : reported[0]?.severity;
      assert.equal(markers.get(line), expected);
    }
    assert.equal(markers.size, new Set(issues.flatMap(issue => issue.line === null ? [] : [issue.line])).size);
  }), {seed: 608, numRuns: 150});
});
