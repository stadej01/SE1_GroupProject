import { expect, test, type Page } from "@playwright/test";

const selectors = ["#new-graph-node", "#starting-node-summary", "#end-node-summary", "#connections-summary",
  "#check-continuity-button", "#view-summary", "#delete-graph-selection"];
const story = '<!-- start: Gate -->\n<!-- end: Market -->\n# Gate\nGuide: Welcome.\n* "Meet the merchant" -> Market\n# Market\nMerchant: Good evening.';

async function expectOneToolbarRow(page: Page) {
  await expect.poll(() => page.evaluate(ids => {
    const column = document.querySelector(".graph-panel")!.getBoundingClientRect();
    const boxes = ids.map(id => document.querySelector(id)!.getBoundingClientRect());
    const y = boxes[0].top + boxes[0].height / 2;
    return ids.filter((id, i) => {
      const b = boxes[i];
      const el = document.querySelector(id)!;
      const caption = el.querySelector(".toolbar-caption");
      const range = document.createRange();
      if (caption) range.selectNodeContents(caption);
      const textRows = caption && getComputedStyle(caption).position !== "absolute"
        ? new Set([...range.getClientRects()].filter(rect => rect.width && rect.height).map(rect => rect.top)).size : 0;
      return textRows > 1 || b.width <= 0 || b.height <= 0 || b.left < column.left || b.right > column.right + .5
        || y < b.top || y > b.bottom || (i > 0 && b.left < boxes[i - 1].right - .5)
        || !el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
    });
  }, selectors)).toEqual([]);
}

test("toolbar controls stay inside their column at the narrow desktop boundary and after resizing", async ({ page }) => {
  await page.setViewportSize({width: 930, height: 888});
  await page.goto("/");
  await page.locator("#markdown-source").fill(story);
  await page.locator("#playtest-trigger").click();
  await page.getByRole("button", {name:/Meet the merchant/}).click();
  await expect(page.getByText("Dialogue ended", {exact:true})).toBeVisible();
  for (const width of [930, 901, 950, 1024, 1120, 1280, 1440, 2560]) {
    await page.setViewportSize({width, height: 888});
    await expectOneToolbarRow(page);
    const divider = page.getByRole("separator");
    await divider.press("End");
    await expectOneToolbarRow(page);
    await divider.press("Home");
    await expectOneToolbarRow(page);
    await divider.dblclick();
  }
  await page.setViewportSize({width:930, height:888});
  await page.locator("#playtest-trigger").click();
  await expectOneToolbarRow(page);
  await page.getByRole("button", {name:"Find in dialogue"}).click();
  await expectOneToolbarRow(page);
});

test("editable menus fit in the compact row and stay inside the graph after a window resize", async ({ page }) => {
  await page.setViewportSize({width:930, height:888});
  await page.goto("/");
  await page.locator("#markdown-source").fill(story);
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  for (const id of ["#new-graph-node", "#starting-node-summary", "#end-node-summary", "#connections-summary", "#view-summary"]) {
    const trigger = page.locator(id);
    await trigger.press("Enter");
    const panel = page.locator("details.toolbar-menu[open] .toolbar-panel");
    await expect(panel).toBeVisible();
    await expect.poll(() => panel.evaluate(el => {
      const b = el.getBoundingClientRect(), c = document.querySelector(".graph-panel")!.getBoundingClientRect();
      return b.left >= c.left - .5 && b.right <= c.right + .5 && el.scrollWidth <= el.clientWidth + 1;
    })).toBe(true);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
  await page.locator("#connections-summary").click();
  await page.setViewportSize({width:901,height:888});
  await expect.poll(() => page.locator(".connections-panel").evaluate(el => el.getBoundingClientRect().right -
    document.querySelector(".graph-panel")!.getBoundingClientRect().right)).toBeLessThanOrEqual(.5);
  await page.getByLabel("Connection target node").focus();
  await expect(page.getByLabel("Connection target node")).toBeFocused();
});


test("toolbar labels and counts fit the available space with different text widths", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const header = page.locator("#graph-panel-header");
  const divider = page.getByRole("separator");
  const contentWidth = () => header.evaluate(el => {
    const style = getComputedStyle(el);
    return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  const labelMode = () => page.locator("#starting-node-summary").evaluate(el => {
    if (getComputedStyle(el.querySelector("svg")!).display !== "none") return "icons";
    return getComputedStyle(el, "::before").content === "none" ? "full" : "short";
  });

  async function resizeGraphTo(width: number) {
    const bar = (await divider.boundingBox())!;
    const x = bar.x + bar.width / 2, y = bar.y + bar.height / 2;
    const delta = (await contentWidth()) - width;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta, y);
    await page.mouse.up();
    await expect.poll(contentWidth).toBe(width);
  }
  async function parse(source: string, count: number) {
    await page.locator("#markdown-source").fill(source);
    await page.getByRole("button", { name: "Parse Markdown" }).click();
    await expect(page.locator("#connections-summary")).toHaveAttribute("data-count", String(count));
  }

  const names = Array.from({ length: 12 }, (_, i) => `Node_${i}`);
  const numbered = [
    ...names.map(id => `<!-- start: ${id} -->`),
    ...names.map(id => `<!-- end: ${id} -->`),
    ...names.map((id, i) => `# ${id}\nGuide: Stop.\n* "Next" -> ${names[(i + 1) % names.length]}`),
  ].join("\n");
  const noEndpoints = [
    "# Hub", "Guide: Choose a route.",
    ...Array.from({ length: 120 }, (_, i) => `* "Route ${i + 1}" -> Exit`),
    "# Exit", "Guide: Goodbye.",
  ].join("\n");
  for (const [source, count] of [["# Gate\nGuide: Welcome.", 0], [story, 1], [numbered, 12], [noEndpoints, 120]] as const) {
    await parse(source, count);
    for (const width of [543, 544, 545, 671, 760, 801, 864, 865, 866, 1024]) {
      await test.step(`${count} links at ${width} CSS pixels`, async () => {
        await resizeGraphTo(width);
        await expectOneToolbarRow(page);
        await expect(page.locator("#connections-summary")).toHaveAccessibleName(`Connections (${count})`);
        const mode = await labelMode();
        if (width === 866) expect(["short", "full"]).toContain(mode);
        else expect(mode).toBe(width <= 544 ? "icons" : width <= 865 ? "short" : "full");
      });
    }
  }

  await test.step("wider text still leaves room for all seven controls", async () => {
    await page.addStyleTag({ content: "#graph-panel-header :is(button, summary) { letter-spacing: 1px; }" });
    await resizeGraphTo(866);
    await expectOneToolbarRow(page);
    expect(["full", "short"]).toContain(await labelMode());
    await expect(page.locator("#connections-summary")).toHaveAccessibleName("Connections (120)");
  });

  await test.step("reparsing at the same width fits the new connection count", async () => {
    await resizeGraphTo(1024);
    await expect.poll(labelMode).toBe("full");
    const freeSpace = () => header.locator(".view-menu").evaluate(menu => parseFloat(getComputedStyle(menu).marginLeft));
    const spaceWith120 = await freeSpace();
    await parse('# Hub\nGuide: Choose.\n* "Go" -> Exit\n# Exit\nGuide: Goodbye.', 1);
    const spaceWithOne = await freeSpace();
    expect(spaceWithOne).toBeGreaterThan(spaceWith120);

    // Reserve a gap between the two measured values: full labels fit for one connection, but overflow for 120.
    const gap = (spaceWithOne + spaceWith120) / 2;
    await page.addStyleTag({content: `#graph-panel-header [data-labels="full"] > .new-node-menu { margin-right: ${gap}px; }`});
    await expectOneToolbarRow(page);
    await expect.poll(labelMode).toBe("full");
    await parse(noEndpoints, 120);
    await expect.poll(labelMode).toBe("short");
    await expectOneToolbarRow(page);
  });
});
