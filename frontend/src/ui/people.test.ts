import { test } from "node:test";
import assert from "node:assert/strict";
import { addButtonLabel, initialsOf, isEmail, matchesQuery, splitEmails, unknownEmail } from "./people";

const people = [
  { id: 1, display_name: "Dana Park", email: "dana@studio.test", member: false },
  { id: 2, display_name: "Ada Writer", email: "ada@example.test", member: true },
];

test("emails are recognised and split on commas, semicolons, and spaces", () => {
  assert.equal(isEmail("dana@studio.test"), true);
  assert.equal(isEmail("dana"), false);
  assert.equal(isEmail("a@b"), false);
  assert.deepEqual(splitEmails("a@x.test, b@x.test;c@x.test  d@x.test"), ["a@x.test", "b@x.test", "c@x.test", "d@x.test"]);
});

test("the add button counts the people chosen", () => {
  assert.equal(addButtonLabel(0), "Add members");
  assert.equal(addButtonLabel(1), "Add 1 member");
  assert.equal(addButtonLabel(3), "Add 3 members");
});

test("an unknown email is one that no listed person uses", () => {
  assert.equal(unknownEmail("cy@studio.test", people), "cy@studio.test");
  assert.equal(unknownEmail("DANA@studio.test", people), null);
  assert.equal(unknownEmail("da", people), null);
});

test("initials skip punctuation and markup", () => {
  assert.equal(initialsOf("Benedict Alexander Montgomery"), "BA");
  assert.equal(initialsOf("<script>alert(1)</script> Studio"), "SS");
  assert.equal(initialsOf("   "), "?");
});

test("project search matches every word, ignoring case", () => {
  assert.equal(matchesQuery("Act 1 — Merchant", "merchant act"), true);
  assert.equal(matchesQuery("Act 1 — Merchant", "heist"), false);
  assert.equal(matchesQuery("Anything", ""), true);
});
