import { expect, test } from "@playwright/test";

test("the new node form distinguishes empty, duplicate and invalid fields before adding dialogue", async ({page}) => {
  await page.goto("/");
  const source = page.locator("#markdown-source");
  await source.fill("<!-- start: A -->\n# A\nGuide: Hi.");
  await page.getByRole("button", {name: "Parse Markdown"}).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await page.locator("#new-graph-node").click();
  const form = page.getByRole("form", {name: "New node"});
  const add = form.getByRole("button", {name: "Add node"});
  await add.click();
  await expect(form.getByText("Enter a node ID.")).toBeVisible();
  await expect(form.getByText("Enter a speaker.")).toBeVisible();
  await expect(form.locator('[name=id]')).toBeFocused();
  await form.locator('[name=id]').fill("A");
  await form.locator('[name=speaker]').fill("Market Guide");
  await form.locator('[name=dialogue]').fill("Welcome.");
  await add.click();
  await expect(form.getByText("A already exists.")).toBeVisible();
  await form.locator('[name=id]').fill("Shop");
  await form.locator('[name=speaker]').fill("Guide!");
  await add.click();
  await expect(form.locator('[name=speaker]')).toBeFocused();
  await expect(form.getByRole("alert")).toContainText("Enter a speaker");
  await form.locator('[name=speaker]').fill("Market Guide");
  await add.click();
  await expect(form).toBeHidden();
  await page.getByRole("button", {name: "Parse Markdown"}).click();
  await expect(source).toHaveValue(/# Shop\nMarket Guide: Welcome\./);
  await expect(page.locator('.react-flow__node[data-id="Shop"]')).toContainText("Market Guide");
});

test("diagnostic source marks follow their snapshot through parse, search, edit and continuity", async ({page}) => {
  await page.goto("/");
  const source = page.locator("#markdown-source");
  const row = (line: number) => page.locator(".search-highlight > div > div").nth(line-1);
  const gutter = (line: number) => page.locator("#line-numbers span").nth(line-1);
  const bad = "<!-- start: A -->\n# A\nGuide: Hello.\n???\n# B\n???";
  await source.fill(bad);
  await page.getByRole("button", {name: "Parse Markdown"}).click();
  await expect(page.getByRole("heading", {name:"Graph blocked by 2 Markdown errors"})).toBeVisible();
  for (const line of [4, 6]) {
    await expect(row(line)).toHaveAttribute("data-severity", "error");
    await expect(gutter(line)).toHaveAttribute("data-severity", "error");
  }
  await expect(page.locator("#diagnostics li").first()).toContainText("A");
  await page.getByRole("button",{name:/Find in dialogue/}).click();
  await expect(row(4)).toHaveAttribute("data-severity", "error");
  await page.keyboard.press("Escape");
  await source.fill(bad.replaceAll("???","Guide: Bye."));
  await expect(page.locator(".source-editor [data-severity]")).toHaveCount(0);
  await page.locator("#check-continuity-button").click();
  await expect(page.locator("#diagnostics-heading")).toHaveText("Continuity");
  await expect(page.locator("#line-numbers [data-severity]").first()).toBeVisible();
  await page.locator("#diagnostics button").first().click();
  await expect(source).toBeFocused();
});

test("selecting a graph node during a run preserves the speech footer until the next step", async ({page}) => {
  await page.goto("/");
  await page.locator("#markdown-source").fill("<!-- start: A -->\n# A\nGuide: First.\nGuide: Second.\n# B\nGuide: Other.");
  await page.locator("#playtest-trigger").click();
  await expect(page.locator("#source-selection")).toHaveText("Ln 3 · A");
  await page.locator('.react-flow__node[data-id="B"] .dlg-node__heading').click();
  await expect(page.locator(".graph-footer")).toContainText("Selected B · Ln 5–6");
  await expect(page.locator("#source-selection")).toHaveText("Ln 3 · A");
  await page.getByRole("button", {name:/^Continue/}).click();
  await expect(page.locator(".graph-footer")).not.toContainText("Selected B");
  await expect(page.locator("#source-selection")).toHaveText("Ln 4 · A");
});

test("editing the source keeps the old run until its replacement starts", async ({page}) => {
  await page.goto("/");
  const source = page.locator("#markdown-source");
  const panel = page.locator("#playtest-panel");
  const original = "<!-- start: A -->\n# A\nGuide: First.\nGuide: Second.";
  await source.fill(original);
  await page.locator("#playtest-trigger").click();
  await expect(panel.getByRole("log")).toContainText("First.");
  await source.fill(original.replace("First.", "Revised."));
  await expect(panel.getByText(/still playing the earlier text/)).toBeVisible();
  await source.press("End");
  for (const key of ["r", "1", "Space"]) await source.press(key);
  await expect(panel.getByRole("log")).toContainText("First.");
  await expect(panel.getByRole("log")).not.toContainText("Revised.");
  const draft = await source.inputValue();
  await panel.getByRole("button", {name:"Restart with changes"}).click();
  await expect(panel.getByRole("log")).toContainText("Revised.");
  await expect(panel.getByRole("log")).not.toContainText("First.");
  await expect(source).toHaveValue(draft);
});

test("editing a node attribute preserves the speakers and executable order", async ({page}) => {
  const markdown = [
    "<!-- start: A -->", "[var: global boolean ready = false]", "# A",
    "Ada: Start. <!-- #line:one -->", "[set: ready = true]", "[if ready] <<jump: B>>",
    "Ben: Unreachable. <!-- #line:two -->", "# B", "Guide: Arrived.",
  ].join("\n");
  await page.goto("/");
  const source = page.locator("#markdown-source");
  await source.fill(markdown);
  await page.getByRole("button", {name:"Parse Markdown"}).click();
  const card = page.locator('.react-flow__node[data-id="A"]');
  await card.locator(".dlg-node__heading").click();
  await page.locator('#node-edit-form [name="audience"]').fill("Player");
  await page.getByRole("button", {name:"Apply to Markdown"}).click();
  await expect(card).toContainText("Ben: Unreachable.");
  await page.locator("#playtest-trigger").click();
  const panel = page.locator("#playtest-panel");
  await expect(panel.getByRole("log")).toContainText("Start.");
  await expect(source).toHaveValue(markdown.replace("# A\n", "# A\n@audience: Player\n"));
  await panel.getByRole("button", {name:/^Continue/}).click();
  await expect(panel.getByRole("log")).toContainText("Arrived.");
  await expect(panel.getByRole("log")).not.toContainText("Unreachable.");
});
