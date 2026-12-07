import assert from "node:assert/strict";
import test from "node:test";
import { filterChoices, moveActive, typeahead, type Choice } from "./listbox";

const choices: Choice[] = [
  { value: "a", label: "Ada's team" },
  { value: "b", label: "Backstage", disabled: true },
  { value: "c", label: "Crew" },
  { value: "d", label: "Cast and crew" },
];

test("arrow keys skip disabled choices and stop at the ends", () => {
  assert.equal(moveActive(choices, 0, "ArrowDown"), 2);
  assert.equal(moveActive(choices, 2, "ArrowUp"), 0);
  assert.equal(moveActive(choices, 3, "ArrowDown"), 3);
  assert.equal(moveActive(choices, 0, "ArrowUp"), 0);
  assert.equal(moveActive(choices, -1, "ArrowDown"), 0);
  assert.equal(moveActive(choices, -1, "ArrowUp"), 3);
  assert.equal(moveActive(choices, 2, "Home"), 0);
  assert.equal(moveActive(choices, 0, "End"), 3);
  assert.equal(moveActive(choices, 2, "Enter"), 2);
  assert.equal(moveActive([{ value: "x", label: "X", disabled: true }], -1, "ArrowDown"), -1);
});

test("typing first letters finds the next match and wraps around", () => {
  assert.equal(typeahead(choices, "c", 0), 2);
  assert.equal(typeahead(choices, "c", 2), 3);
  assert.equal(typeahead(choices, "c", 3), 2);
  assert.equal(typeahead(choices, "CR", -1), 2);
  assert.equal(typeahead(choices, "b", 0), -1);
  assert.equal(typeahead(choices, "", 0), -1);
});

test("suggestions match every typed word, ignoring case", () => {
  assert.deepEqual(filterChoices(choices, "crew").map(choice => choice.value), ["c", "d"]);
  assert.deepEqual(filterChoices(choices, "CAST crew").map(choice => choice.value), ["d"]);
  assert.equal(filterChoices(choices, "").length, 4);
  assert.equal(filterChoices(choices, "zzz").length, 0);
});
