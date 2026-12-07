import { randomUUID } from "node:crypto";
import fc from "fast-check";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

async function openEditor(page: Page, markdown: string) {
  await page.goto("/accounts/register/");
  await page.getByLabel(/^Email/).fill(`graph-${randomUUID()}@example.com`);
  await page.getByLabel(/^Display name/).fill("Playtest reader");
  await page.getByLabel(/^Password:?$/).fill("Playtest-browser-42!");
  await page.getByLabel(/^Password confirmation/).fill("Playtest-browser-42!");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "New project", exact: true }).first().click();
  await page.getByLabel("Project name").fill("Feedback");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.locator("#markdown-source").fill(markdown);
  await page.locator("#playtest-trigger").click();
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  await page.locator(".pt-say.is-live").evaluateAll(async entries => {
    await Promise.all(entries.flatMap(entry => entry.getAnimations().map(animation => animation.finished)));
  });
  const path = info.outputPath(name + ".png");
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}

const variableDialogue = `<!-- start: Counter -->
<!-- start: Other -->
[var: global integer visits = 10]
# Counter
Guide: Start.
[set: visits = visits + 1]
Guide: Counted.
Guide: Pick a path.
* "Count again" -> Counter
* "Leave" -> Other
# Other
Guide: Done.
`;

test("the entry uses Play until a start is chosen, and the graph legend follows the session", async ({ page }, info) => {
  await openEditor(page, variableDialogue);
  const trigger = page.locator("#playtest-trigger");
  await expect(page.getByRole("heading", { name: "Ready to play" })).toBeVisible();
  await expect(trigger.locator("svg path")).toBeVisible();
  await expect(trigger.locator("svg rect")).toBeHidden();
  await page.getByRole("button", { name: "Start playtest" }).click();
  await expect(trigger.locator("svg rect")).toBeVisible();
  const legend = page.locator(".dlg-legend");
  await expect(legend).toContainText("Current node");
  await expect(legend).toContainText("Path taken");
  await expect(legend).not.toContainText("Player choice");
  const current = page.locator(".play-current");
  const flag = current.getByText("CURRENT", { exact: true });
  await expect(flag).toHaveCSS("background-color", "rgb(36, 92, 154)");
  const row = await current.boundingBox(), tag = await flag.boundingBox();
  expect(tag!.y + tag!.height).toBeLessThanOrEqual(row!.y);
  await screenshot(page, info, "Running legend");
  await trigger.click();
  await expect(legend).toContainText("Player choice");
  await expect(legend).not.toContainText("Path taken");
});

for (const motion of ["reduce", "no-preference"] as const) {
  test.describe(`under ${motion} motion`, () => {
    test.use({ reducedMotion: motion, viewport: { width: 1280, height: 800 } });

    test("variable feedback distinguishes the current step, earlier changes, and a restart", async ({ page }, info) => {
      await openEditor(page, variableDialogue);
      await page.getByRole("button", { name: "Start playtest" }).click();
      const panel = page.getByRole("complementary", { name: "Playtest" });
      const variables = panel.getByRole("button", { name: /Variables/ });
      const variable = panel.locator(".pt-variable").filter({ hasText: "visits" });
      for (const value of [11, 12, 13]) {
        await panel.getByRole("button", { name: "Continue" }).click();
        await expect.soft(variable).toHaveCSS("background-color", "rgb(255, 249, 233)", {timeout: 600});
        await expect.soft(variable.locator("s")).toHaveText("10", {timeout: 600});
        await expect(variable.locator("strong")).toHaveText(String(value));
        if (value === 11) {
          await screenshot(page, info, "Value changed on this step");
          await variables.click();
          await expect(variable).toBeHidden();
          await expect(variables).toHaveAttribute("aria-expanded", "false");
          await variables.click();
          await expect(variable.locator("strong")).toHaveText("11");
        }
        await panel.getByRole("button", { name: "Continue" }).click();
        await expect(variable).not.toHaveCSS("background-color", "rgb(255, 249, 233)");
        await expect(panel.getByRole("button", { name: /Count again/ })).toBeVisible();
        await panel.getByRole("button", { name: /Count again/ }).click();
      }
      await panel.getByRole("button", { name: "Restart" }).click();
      await expect(variable.locator("s")).toHaveCount(0);
      await expect(variable.locator("strong")).toHaveText("10");
    });

    test("the camera follows each selected branch and distinguishes repeated traversals from a keyboard preview", async ({ page }, info) => {
      const length = 9;
      const nodes = Array.from({ length }, (_, i) => `# Scene_${i}
Guide: Scene ${i}.
* "Stay" -> Scene_${i}
* "Forward" -> Scene_${(i + 1) % length}`);
      await openEditor(page, "<!-- start: Scene_0 -->\n" + nodes.join("\n"));
      const panel = page.getByRole("complementary", { name: "Playtest" });
      const graph = page.locator(".react-flow");
      const viewport = page.locator(".react-flow__viewport");
      const zoom = () => viewport.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).a);
      await expect(panel.getByRole("button", { name: /Forward/ })).toBeVisible();
      await expect.poll(zoom, {timeout: 1500}).toBeGreaterThanOrEqual(0.69);
      let capturedTraversal = false;
      await fc.assert(fc.asyncProperty(fc.array(fc.boolean(), { minLength: 1, maxLength: 6 }), async moves => {
        await panel.getByRole("button", { name: "Restart" }).click();
        let destination = 0;
        for (const advance of moves) {
          destination = advance ? (destination + 1) % length : destination;
          const reply = panel.getByRole("button", { name: advance ? /Forward/ : /Stay/ });
          const previousTrail = page.locator(".dlg-play-trail");
          const previousNode = await previousTrail.count() ? await previousTrail.elementHandle() : null;
          await panel.getByRole("log").focus();
          await page.keyboard.press("Tab");
          if (advance) await page.keyboard.press("Tab");
          await expect(reply).toBeFocused();
          await expect(graph.locator(`.react-flow__node[data-id="Scene_${destination}"] .dlg-node`)).toHaveClass(/play-preview/);
          await expect(graph.locator(".dlg-edge-label.play-preview")).toHaveText(advance ? "Forward" : "Stay");
          await page.keyboard.press("Enter");
          const visited = graph.locator(".dlg-node.play-visited");
          if (await visited.count()) {
            await expect(visited.first()).toHaveCSS("background-color", "rgb(238, 244, 250)");
            await expect(visited.first().getByText("Visited", { exact: true })).toBeVisible();
          }
          const active = graph.locator(`.react-flow__node[data-id="Scene_${destination}"] .play-current`);
          await expect(active).toBeVisible();
          await expect(previousTrail).toHaveCount(1);
          if (previousNode) expect(await previousNode.evaluate(el => el.isConnected)).toBe(false);
          if (motion === "reduce") {
            await expect(previousTrail).toHaveCSS("animation-name", "none");
            await expect(previousTrail).toBeHidden();
          } else {
            await expect(previousTrail).not.toHaveCSS("animation-name", "none");
            if (advance && !capturedTraversal) {
              const firstOffset = await previousTrail.evaluate(el => getComputedStyle(el).strokeDashoffset);
              await expect.poll(() => previousTrail.evaluate(el => getComputedStyle(el).strokeDashoffset),
                { intervals: [16], timeout: 700 }).not.toBe(firstOffset);
              await screenshot(page, info, "Traversal in progress");
              capturedTraversal = true;
            }
          }
          await expect.poll(async () => {
            const frame = await graph.boundingBox(), card = await active.boundingBox();
            return !!frame && !!card && card.x >= frame.x && card.x + card.width <= frame.x + frame.width
              && card.y >= frame.y && card.y + card.height <= frame.y + frame.height;
          }, { timeout: 1800 }).toBe(true);
        }
      }), { numRuns: 5, seed: 806, examples: [[[false, false, true, true, false, true, true]]] });
      await screenshot(page, info, "Followed branch and visited edges");
      await panel.getByRole("button", { name: "Restart" }).click();
      await expect(graph.locator(".dlg-play-trail,.play-visited")).toHaveCount(0);
      await expect(graph.locator('.react-flow__node[data-id="Scene_0"] .play-current')).toBeVisible();
    });

    test("Enter advances one line, Space scrolls the transcript, and focused buttons keep their keys", async ({ page }, info) => {
      const lines = Array.from({ length: 18 }, (_, i) => `Guide: Line ${i + 1}. The road crosses a valley and follows the river west.`);
      await openEditor(page, "<!-- start: Road -->\n# Road\n" + lines.join("\n"));
      const panel = page.getByRole("complementary", { name: "Playtest" });
      const transcript = panel.getByRole("log");
      const spoken = transcript.locator(".pt-say");
      const next = panel.getByRole("button", { name: "Continue" });
      const scrollTop = () => transcript.evaluate(el => el.scrollTop);
      await expect(transcript).toHaveCSS("scroll-behavior", motion === "reduce" ? "auto" : "smooth");
      await expect(panel).toBeFocused();
      await expect(spoken).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect(spoken).toHaveCount(2);

      for (let i = 2; i < lines.length - 2; i++) await next.click();
      await transcript.press("Home");
      await expect.poll(scrollTop).toBe(0);
      await page.keyboard.press("Space");
      await expect(transcript).toBeFocused();
      await expect.poll(scrollTop).toBeGreaterThan(0);
      await expect(spoken).toHaveCount(lines.length - 2);
      await expect(panel.locator(".pt-continue kbd")).toHaveText(["Enter"]);

      for (const key of ["Space", "Enter"]) {
        await transcript.press("Tab");
        await expect(next).toBeFocused();
        const before = await spoken.count();
        await page.keyboard.press(key);
        await expect(spoken).toHaveCount(before + 1);
      }
      await expect(panel.getByText("Dialogue ended")).toBeVisible();
      await expect.poll(() => transcript.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
      expect(await transcript.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      if (motion === "reduce") await expect(transcript.locator(".is-live")).toHaveCSS("animation-name", "none");
      await screenshot(page, info, "End of long transcript");
    });
  });
}
