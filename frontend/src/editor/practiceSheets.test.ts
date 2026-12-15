import assert from "node:assert/strict";
import { test } from "node:test";
import { practiceSheets } from "./practiceSheets";
import { lessonStart } from "./syntaxGuide";

test("reopening restores each user's lesson, individual sheets and completion", () => {
  const data = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  });
  const first = practiceSheets("1", storage);
  first.write("arbitrary text");
  first.open(4);
  assert.equal(first.text, lessonStart(4));
  first.complete();
  first.write("");
  const revisited = practiceSheets("1", storage);
  assert.equal(revisited.index, 4);
  assert.equal(revisited.text, "");
  revisited.open(0);
  assert.equal(revisited.text, "arbitrary text");
  assert.deepEqual(revisited.completed, [4]);
  assert.equal(practiceSheets("2", storage).text, "");
  revisited.write(lessonStart(0));
  assert.equal(practiceSheets("1", storage).text, "");
});

test("corrupt or unavailable storage keeps the tutorial usable for the visit", () => {
  for (const storage of [
    () => ({ getItem: () => "{broken", setItem() {} }),
    () => ({ getItem: () => '{"lesson":9,"sheets":{}}', setItem() {} }),
    () => { throw new Error("storage blocked"); },
  ]) {
    const sheets = practiceSheets("1", storage);
    assert.equal(sheets.text, "");
    sheets.write("my sheet");
    sheets.open(6);
    assert.equal(sheets.text, lessonStart(6));
    sheets.open(0);
    assert.equal(sheets.text, "my sheet");
  }
});
