import { expect, test, type Locator, type TestInfo } from "@playwright/test";

async function checkCenter(button: Locator, state: string, info: TestInfo) {
  const offsets = await button.evaluate(control => {
    const svg = control.querySelector("svg")!;
    const glyph = svg.querySelector("path")!;
    const box = control.getBoundingClientRect();
    const offset = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x + rect.width / 2 - box.x - box.width / 2, y: rect.y + rect.height / 2 - box.y - box.height / 2 };
    };
    return { svg: offset(svg), glyph: offset(glyph) };
  });
  const screenshot = info.outputPath(state + ".png");
  await button.locator("..").screenshot({ path: screenshot });
  await info.attach(state, { path: screenshot, contentType: "image/png" });
  await info.attach(state + " center offsets in CSS pixels", { body: JSON.stringify(offsets), contentType: "application/json" });
  for (const [part, { x, y }] of Object.entries(offsets)) {
    expect.soft(Math.abs(x), `${state} ${part} horizontal offset (${x}px)`).toBeLessThanOrEqual(0.5);
    expect.soft(Math.abs(y), `${state} ${part} vertical offset (${y}px)`).toBeLessThanOrEqual(0.5);
  }
}

for (const [width, height] of [[930, 888], [1280, 800], [1440, 900]]) {
  test(`the delete icon stays centered at ${width} by ${height} in both toolbar layouts`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.locator("#markdown-source").fill("<!-- start: Welcome -->\n# Welcome\nGuide: Hello.");
    await page.getByRole("button", { name: "Parse Markdown" }).click();
    const node = page.locator('.react-flow__node[data-id="Welcome"] .dlg-node__heading');
    await expect(node).toBeVisible();
    const button = page.getByRole("button", { name: /^Delete selected/ });
    await expect(button).toBeDisabled();
    await checkCenter(button, "No selection", info);
    await node.click();
    await expect(button).toBeEnabled();
    await checkCenter(button, "Node selected", info);
    await page.locator("#playtest-trigger").click();
    await expect(page.locator("#playtest-panel")).toBeVisible();
    await expect(button).toBeDisabled();
    await checkCenter(button, "Playtest open", info);
  });
}
