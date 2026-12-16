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
  const revised = original.replace("First.", "Revised.");
  await source.fill(revised);
  await expect(panel.getByText(/still playing the earlier text/)).toBeVisible();
  await source.press("End");
  for (const key of ["r", "1", "Space", "Enter"]) await source.press(key);
  await expect(source).toHaveValue(revised + "r1 \n");
  await expect(source).toBeFocused();
  await expect(panel.getByRole("log")).toContainText("First.");
  await expect(panel.getByRole("log")).not.toContainText("Second.");
  await expect(panel.getByRole("log")).not.toContainText("Revised.");
  const draft = await source.inputValue();
  await panel.getByRole("button", {name:"Restart with changes"}).click();
  await expect(panel.getByRole("log")).toContainText("Revised.");
  await expect(panel.getByRole("log")).not.toContainText("First.");
  await expect(source).toHaveValue(draft);
});

test("parsing mixed speakers reports the conflicting line and preserves the draft", async ({page}) => {
  const markdown = "<!-- start: A -->\n# A\nAda: Hello.\nBen: Goodbye.";
  await page.goto("/");
  const source = page.locator("#markdown-source");
  await source.fill(markdown);
  await page.getByRole("button", {name: "Parse Markdown"}).click();
  await expect(page.locator("#diagnostics")).toContainText('this line uses "Ben"');
  await expect(source).toHaveValue(markdown);
});

test("editing a node attribute preserves the speaker and executable order", async ({page}) => {
  const markdown = [
    "<!-- start: A -->", "[var: global boolean ready = false]", "# A",
    "Ada: Start. <!-- #line:one -->", "[set: ready = true]", "[if ready] <<jump: B>>",
    "Ada: Unreachable. <!-- #line:two -->", "# B", "Guide: Arrived.",
  ].join("\n");
  await page.goto("/");
  const source = page.locator("#markdown-source");
  await source.fill(markdown);
  await page.getByRole("button", {name:"Parse Markdown"}).click();
  const card = page.locator('.react-flow__node[data-id="A"]');
  await card.locator(".dlg-node__heading").click();
  await page.locator('#node-edit-form [name="audience"]').fill("Player");
  await page.getByRole("button", {name:"Apply to Markdown"}).click();
  await expect(card).toContainText("Ada: Unreachable.");
  await page.locator("#playtest-trigger").click();
  const panel = page.locator("#playtest-panel");
  await expect(panel.getByRole("log")).toContainText("Start.");
  await expect(source).toHaveValue(markdown.replace("# A\n", "# A\n@audience: Player\n"));
  await panel.getByRole("button", {name:/^Continue/}).click();
  await expect(panel.getByRole("log")).toContainText("Arrived.");
  await expect(panel.getByRole("log")).not.toContainText("Unreachable.");
});

test("the playtest snapshot stays read-only while the author parses and restarts an edited draft", async ({ page }) => {
  await page.goto("/");
  const source = page.locator("#markdown-source");
  const trigger = page.locator("#playtest-trigger");
  const card = page.locator('.react-flow__node[data-id="A"]');
  const panel = page.locator("#playtest-panel");
  const parse = page.getByRole("button", { name: "Parse Markdown" });
  const draft = "<!-- start: A -->\n# A\nGuide: First.\nGuide: Second.";
  const requests: unknown[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/sync") requests.push(request.postDataJSON());
  });
  await source.fill(draft);
  await parse.click();
  await expect(card).toBeVisible();
  await trigger.click();
  await expect(panel.getByRole("log")).toContainText("First.");
  const menus = ["new-graph-node", "starting-node-summary", "end-node-summary", "connections-summary"];
  for (const id of menus) {
    const menu = page.locator("#" + id);
    await expect(menu).toHaveAttribute("aria-disabled", "true");
    const box = (await menu.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(menu.locator("..")).not.toHaveAttribute("open", "");
    await menu.press("Enter");
    await expect(menu.locator("..")).not.toHaveAttribute("open", "");
  }
  await page.locator("#view-summary").click();
  await expect(page.locator("#graph-layout")).toBeDisabled();
  await expect(page.locator("#rotate-edge-labels")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(card).not.toHaveClass(/\bdraggable\b/);
  await card.click();
  const position = await card.evaluate(el => el.style.transform);
  await card.press("ArrowRight");
  expect(await card.evaluate(el => el.style.transform)).toBe(position);

  const broken = draft + '\n* "Go" -> Missing';
  await source.fill(broken);
  await parse.click();
  await expect(page.locator("#parse-status")).toHaveText("Graph blocked by errors");
  await expect(card).toBeVisible();
  await panel.getByRole("button", { name: "Continue" }).click();
  await expect(panel.getByRole("log")).toContainText("Second.");

  const revised = draft.replace("First.", "Changed.");
  await source.fill(revised);
  await panel.getByRole("button", { name: "Restart with changes" }).click();
  await expect(panel.getByRole("log")).toContainText("Changed.");
  expect(requests).toEqual([
    { markdown_source: draft }, { markdown_source: draft, include_playtest: true },
    { markdown_source: broken }, { markdown_source: revised, include_playtest: true },
  ]);
  await trigger.click();
  for (const id of menus) await expect(page.locator("#" + id)).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("#graph-layout")).toBeEnabled();
  await expect(card).toHaveClass(/\bdraggable\b/);
});

test("graph undo waits until the playtest closes and preserves the deletion history", async ({ page }) => {
  const draft = "<!-- start: A -->\n# A\nGuide: Ready.\n# Spare\nGuide: Unused.";
  const source = page.locator("#markdown-source");
  const parse = page.getByRole("button", { name: "Parse Markdown" });
  const trigger = page.locator("#playtest-trigger");
  const spare = page.locator('.react-flow__node[data-id="Spare"]');
  await page.goto("/");
  await source.fill(draft);
  await parse.click();
  await spare.locator(".dlg-node__heading").click();
  await page.locator("#delete-graph-selection").click();
  await expect(spare).toHaveCount(0);
  await trigger.click();
  await expect(page.locator("#playtest-panel")).toContainText("Dialogue ended");
  await expect(source).not.toHaveValue(draft);
  const afterDeletion = await source.inputValue();
  await page.locator("#playtest-panel").press("ControlOrMeta+z");
  await expect(source).toHaveValue(afterDeletion);
  await trigger.click();
  await trigger.press("ControlOrMeta+z");
  await expect(source).toHaveValue(draft);
  await expect(spare).toBeVisible();
});
