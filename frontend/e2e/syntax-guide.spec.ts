import { expect, test } from "@playwright/test";

test("the syntax guide inserts without replacing Markdown or the selected text", async ({ page }) => {
  await page.goto("/");
  const source = page.getByRole("textbox", { name: "Markdown", exact: true });
  const guide = page.getByRole("complementary", { name: "Syntax guide" });
  const trigger = page.getByRole("button", { name: "Syntax guide", exact: true });
  const insert = (sample: string) => guide.getByRole("button", { name: `Insert ${sample}`, exact: true });
  const original = await source.inputValue();
  const appended = "<!-- REVIEW: Is this line too harsh? -->";

  await trigger.click();
  await expect(guide.getByRole("heading", { level: 4 })).toHaveCount(13);
  await expect(guide.getByRole("button", { name: /^Insert / })).toHaveCount(15);
  await insert(appended).click();
  const separator = original.endsWith("\n") ? "" : "\n";
  await expect(source).toHaveValue(`${original}${separator}${appended}\n`);

  const draft = "# Start\nNarrator: Keep this line.\n\n# Next\nNarrator: Keep this too.";
  await source.fill(draft);
  const startOfSecondLine = await source.evaluate(field => {
    const style = getComputedStyle(field);
    return { x: 1, y: parseFloat(style.paddingTop) + 1.5 * parseFloat(style.lineHeight) };
  });
  await source.click({ position: startOfSecondLine });
  const retainedLine = "Narrator: Keep this line.";
  for (const character of retainedLine) await source.press("Shift+ArrowRight");
  const selection = await source.evaluate(field => {
    const input = field as HTMLTextAreaElement;
    return input.value.slice(input.selectionStart, input.selectionEnd);
  });
  expect(selection).toBe(retainedLine);

  const dialogue = "Merchant: Welcome, traveler.";
  await insert(dialogue).click();
  const withDialogue = draft.replace("\n\n", `\n${dialogue}\n\n`);
  await expect(source).toHaveValue(withDialogue);
  await expect(source).toBeFocused();
  const caret = withDialogue.indexOf(dialogue) + dialogue.length;
  await expect(source).toHaveJSProperty("selectionStart", caret);
  await expect(source).toHaveJSProperty("selectionEnd", caret);
  const marker = page.locator(".source-line-mark.is-new");
  await expect(marker).toBeVisible();
  await expect(marker).toHaveCount(0, { timeout: 4_000 });

  await source.press("ArrowDown");
  const note = "<!-- REVIEW: Is this line too harsh? -->";
  await insert(note).click();
  const withNote = withDialogue.replace("\n\n", `\n${note}\n`);
  await expect(source).toHaveValue(withNote);

  const start = "<!-- start: Node_Greeting -->";
  await insert(start).click();
  await expect(source).toHaveValue(`${start}\n${withNote}`);
});

test("the syntax guide hands off to Find, Playtest and the Markdown error entry", async ({ page }) => {
  await page.goto("/");
  const source = page.getByRole("textbox", { name: "Markdown", exact: true });
  const trigger = page.getByRole("button", { name: "Syntax guide", exact: true });
  const guide = page.getByRole("complementary", { name: "Syntax guide" });
  const playtest = page.getByRole("complementary", { name: "Playtest" });
  const find = page.getByRole("button", { name: "Find in dialogue" });

  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-pressed", "true");
  await find.click();
  await expect(guide).toBeHidden();
  await expect(find).toHaveAttribute("aria-expanded", "true");
  await trigger.click();
  await expect(find).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  await expect(trigger).toBeFocused();

  await source.fill("<!-- start: A -->\n# A\nGuide: First.\nGuide: Second.");
  await trigger.click();
  await page.getByRole("button", { name: "Playtest", exact: true }).click();
  await expect(guide).toBeHidden();
  const log = playtest.getByRole("log");
  await expect(log).toContainText("First.");
  await playtest.press("Enter");
  await expect(log).toContainText("Second.");
  await trigger.click();
  await expect(guide).toBeVisible();
  await expect(playtest).toBeHidden();
  await expect(page.getByRole("button", { name: "Stop playtest", exact: true })).toBeVisible();
  await guide.getByRole("button", { name: "Close syntax guide" }).click();
  await expect(playtest).toBeVisible();
  await expect(log).toContainText("Second.");
  await playtest.press("Escape");

  await source.fill("# A\nGuide: First.\n???");
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await expect(page.getByRole("heading", { name: "Markdown errors" })).toBeVisible();
  await page.getByRole("button", { name: "Open the syntax reference" }).click();
  await expect(guide.getByRole("heading", { name: "Basics" })).toBeVisible();
});
