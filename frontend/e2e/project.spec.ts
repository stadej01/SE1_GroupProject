import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

const markdown = `<!-- start: Node_Greeting -->
# Node_Greeting
<!-- category: shop, color: blue -->
Merchant: Welcome, traveler.
* "Browse the shop" -> Node_Shop

# Node_Shop
Merchant: Take your time.
<<jump: Node_Greeting>>
`;

async function register(page: Page) {
  const email = `project-${randomUUID()}@example.com`;
  const password = "Project-browser-42!";
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Display name").fill("Browser tester");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Password confirmation").fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Browser tester's team", exact: true })).toBeVisible();
  return { email, password };
}

async function createProject(page: Page) {
  const name = `Browser project ${randomUUID()}`;
  await page.getByRole("button", { name: "New project", exact: true }).first().click();
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.locator("#markdown-source")).toBeEnabled();
  await expect(page.locator("#markdown-source")).toHaveValue("");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  return { name, url: page.url() };
}

async function parse(page: Page) {
  await page.locator("#markdown-source").fill(markdown);
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
}

async function expectInsideWindow(locator: Locator) {
  const box = (await locator.boundingBox())!;
  const width = await locator.page().evaluate(() => document.documentElement.clientWidth);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("#save-status")).toHaveText("Saved");
}

async function positions(page: Page) {
  // Node transforms use graph coordinates, independent of the viewport zoom.
  return page.locator(".react-flow__node").evaluateAll(nodes =>
    Object.fromEntries(nodes.map(node => {
      const transform = new DOMMatrixReadOnly((node as HTMLElement).style.transform);
      return [node.getAttribute("data-id"), { x: transform.m41, y: transform.m42 }];
    })));
}

async function dragNode(page: Page) {
  const before = await positions(page);
  const heading = page.locator('.react-flow__node[data-id="Node_Greeting"] .dlg-node__heading');
  const box = await heading.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 65, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator("#save-status")).toHaveText("Unsaved changes");
  const after = await positions(page);
  expect(after.Node_Greeting).not.toEqual(before.Node_Greeting);
  return after;
}

const backLink = (page: Page) => page.getByRole("link", { name: "← Projects", exact: true });
const leaveDialog = (page: Page) => page.getByRole("dialog", { name: "Save your changes before leaving?" });
const leaveButton = (page: Page, name: string) => leaveDialog(page).getByRole("button", { name, exact: true });

async function expectHome(page: Page) {
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
}

async function reopen(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("#markdown-source")).toBeEnabled();
}

function recordDialogs(page: Page) {
  const dialogs: string[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  return dialogs;
}

async function savedProjectWithEdit(page: Page) {
  await register(page);
  const project = await createProject(page);
  await parse(page);
  await save(page);
  const edited = markdown.replace("Welcome, traveler.", "An unsaved greeting.");
  await page.locator("#markdown-source").fill(edited);
  await expect(page.locator("#save-status")).toHaveText("Unsaved changes");
  return { ...project, edited };
}

test("the divider resizes the panels, remembers the width, and resets on double-click", async ({ page }) => {
  await register(page);
  await createProject(page);
  const markdownPanel = page.locator(".source-panel");
  const width = async () => (await markdownPanel.boundingBox())!.width;
  const divider = page.getByRole("separator", { name: "Resize Markdown and graph panels" });
  const startWidth = await width();
  const box = (await divider.boundingBox())!;
  await page.mouse.move(box.x, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 320, { steps: 10 });
  await page.mouse.up();
  const dragged = await width();
  expect(Math.abs(dragged - (startWidth + 220))).toBeLessThanOrEqual(1);

  await page.reload();
  await expect(page.locator("#markdown-source")).toBeEnabled();
  expect(await width()).toBe(dragged);

  await divider.dblclick();
  expect(Math.abs(await width() - startWidth)).toBeLessThanOrEqual(1);
  await page.reload();
  await expect(page.locator("#markdown-source")).toBeEnabled();
  expect(Math.abs(await width() - startWidth)).toBeLessThanOrEqual(1);

  await divider.focus();
  await page.keyboard.press("Home");
  expect(await width()).toBe(280);
  await page.keyboard.press("ArrowRight");
  expect(await width()).toBe(304);
  await page.keyboard.press("Shift+ArrowLeft");
  expect(await width()).toBe(280);
  await page.keyboard.press("End");
  expect((await page.locator(".graph-panel").boundingBox())!.width).toBeGreaterThanOrEqual(420);
});

test("Connections adds and deletes a link, and only one toolbar panel stays open", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  const connections = page.locator("#connections-summary");
  await expect(connections).toHaveText("Connections (2)");
  await expect(page.locator("#connection-from")).toBeHidden();
  const graphLeft = () => page.locator("#graph-panel-header").evaluate(header => header.getBoundingClientRect().left);
  const left = await graphLeft();

  // Typing right after opening must not scroll the page sideways to reach a panel still off screen.
  await connections.click();
  await page.locator("#connection-from").fill("Node_Greeting");
  await page.locator("#connection-to").fill("Node_Shop");
  await expectInsideWindow(page.locator(".connections-panel"));
  expect(await graphLeft()).toBe(left);
  await page.locator("#connection-kind").selectOption("jump");
  await page.getByRole("button", { name: "+ Connect nodes", exact: true }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await expect(connections).toHaveText("Connections (3)");

  await page.locator("#connection-delete").selectOption({ label: "Node_Greeting → Node_Shop (jump)" });
  await page.getByRole("button", { name: "Delete connection", exact: true }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await expect(connections).toHaveText("Connections (2)");

  await page.locator("#view-summary").click();
  await expect(page.locator("#graph-layout")).toBeVisible();
  await expect(page.locator("#connection-from")).toBeHidden();
  await page.locator("#starting-node-summary").click();
  await expect(page.locator("#starting-node-list")).toBeVisible();
  await expect(page.locator("#graph-layout")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#starting-node-list")).toBeHidden();
  await connections.click();
  await expect(page.locator("#connection-from")).toBeVisible();
  // Click below the open menu, which can cover the top of the canvas.
  const pane = page.locator(".react-flow__pane");
  const { width, height } = (await pane.boundingBox())!;
  await pane.click({ position: { x: Math.floor(width / 2), y: height - 32 } });
  await expect(page.locator("#connection-from")).toBeHidden();
});

test("Export JSON downloads the saved dialogue as a JSON file", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  await save(page);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const exported = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(exported.start_nodes).toEqual(["Node_Greeting"]);
  expect(exported.nodes.map((node: { id: string }) => node.id)).toEqual(["Node_Greeting", "Node_Shop"]);
  await expect(page.locator("#save-status")).toHaveText(`Exported ${download.suggestedFilename()}`);
});

test("selecting a node or connection marks its Markdown, and key presses leave the text alone", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  await save(page);
  const source = page.locator("#markdown-source");
  const mark = page.locator("#source-line-mark");
  const pressKeys = async () => {
    for (const key of ["x", "Space", "Enter", "ArrowRight"]) await page.keyboard.press(key);
  };
  const expectTextUntouched = async () => {
    await expect(source).toHaveValue(markdown);
    await expect(source).not.toBeFocused();
    await expect(page.locator("#save-status")).not.toHaveText("Unsaved changes");
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
  };

  const before = await positions(page);
  await page.locator('.react-flow__node[data-id="Node_Greeting"]').click();
  await expect(page.locator("#source-selection")).toHaveText("Ln 2, Col 1 · Node_Greeting");
  const area = (await source.boundingBox())!;
  const marked = (await mark.boundingBox())!;
  const [padding, lineHeight] = await source.evaluate(el => {
    const style = getComputedStyle(el);
    return [parseFloat(style.paddingTop), parseFloat(style.lineHeight)];
  });
  expect(marked.y - area.y).toBeCloseTo(padding + lineHeight, 0);
  expect(marked.height).toBeCloseTo(5 * lineHeight, 0);
  await pressKeys();
  await expectTextUntouched();
  await expect(mark).toBeVisible();
  expect(await positions(page)).toEqual(before);

  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await expect(mark).toBeHidden();

  const edge = (await page.locator(".react-flow__edge-interaction").first().boundingBox())!;
  await page.mouse.click(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await expect(page.locator("#parse-status")).toHaveText("In sync");
  await expect(mark).toBeVisible();
  await pressKeys();
  await expectTextUntouched();

  await source.click();
  await expect(mark).toBeHidden();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("Z");
  await expect(source).toHaveValue(markdown + "Z");
  await expect(page.locator("#parse-status")).toHaveText("Edited — parse again");
  await expect(page.locator("#save-status")).toHaveText("Unsaved changes");
});

test("the node details close on an empty click or ×, but keep unapplied changes open", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  await expect(page.locator("#parse-button")).toHaveText("Parse");
  const details = page.locator(".node-edit-panel");
  const node = page.locator('.react-flow__node[data-id="Node_Greeting"]');
  const emptyCanvas = page.locator(".react-flow__pane");
  const speaker = details.getByLabel("Speaker (required)");
  const clickEmptyCanvas = () => emptyCanvas.click({ position: { x: 20, y: 20 } });

  await node.click();
  await expect(details).toBeVisible();
  await clickEmptyCanvas();
  await expect(details).toBeHidden();

  await node.click();
  await details.getByRole("button", { name: "Close node details", exact: true }).click();
  await expect(details).toBeHidden();

  await node.click();
  const canvas = (await emptyCanvas.boundingBox())!;
  await page.mouse.move(canvas.x + 30, canvas.y + 30);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 90, canvas.y + 70, { steps: 6 });
  await page.mouse.up();
  await expect(details).toBeVisible();

  await speaker.fill("Innkeeper");
  await clickEmptyCanvas();
  await expect(details).toBeVisible();
  await expect(details.getByRole("alert")).toContainText("not applied");
  await expect(speaker).toHaveValue("Innkeeper");

  await details.getByRole("button", { name: "Apply to Markdown", exact: true }).click();
  await expect(page.locator("#parse-status")).toHaveText("Graph edits pending");
  await expect(details.getByRole("alert")).toHaveText("");
  await clickEmptyCanvas();
  await expect(details).toBeHidden();

  await node.click();
  await speaker.fill("Discard me");
  await details.getByRole("button", { name: "Close node details", exact: true }).click();
  await expect(details).toBeHidden();
  await node.click();
  await expect(speaker).toHaveValue("Innkeeper");
});

test("clicking another node keeps unapplied changes and switches once there are none", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  const details = page.locator(".node-edit-panel");
  const hint = details.getByRole("alert");
  const nodeId = details.getByLabel("Node ID");
  const speaker = details.getByLabel("Speaker (required)");
  const greeting = page.locator('.react-flow__node[data-id="Node_Greeting"]');
  const shop = page.locator('.react-flow__node[data-id="Node_Shop"]');

  await shop.click();
  await expect(nodeId).toHaveValue("Node_Shop");
  await greeting.click();
  await expect(nodeId).toHaveValue("Node_Greeting");
  await details.getByRole("button", { name: "Close node details", exact: true }).click();

  await shop.click();
  await speaker.fill("Innkeeper");
  await greeting.click();
  await expect(nodeId).toHaveValue("Node_Shop");
  await expect(speaker).toHaveValue("Innkeeper");
  await expect(hint).toContainText("not applied");

  await details.getByRole("button", { name: "Apply to Markdown", exact: true }).click();
  await expect(page.locator("#parse-status")).toHaveText("Graph edits pending");
  await expect(hint).toHaveText("");
  await greeting.click();
  await expect(nodeId).toHaveValue("Node_Greeting");
  await expect(hint).toHaveText("");

  await speaker.fill("Discard me");
  await greeting.click();
  await expect(speaker).toHaveValue("Discard me");
  await expect(hint).toContainText("not applied");
  await details.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(details).toBeHidden();
  await greeting.click();
  await expect(speaker).toHaveValue("Merchant");
  await expect(hint).toHaveText("");
});

test("the highlight stays on the node being edited, and dragging moves only the dragged node", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  const yellow = "rgb(245, 184, 0)";
  const plain = "rgb(182, 194, 207)";
  const details = page.locator(".node-edit-panel");
  const greeting = page.locator('.react-flow__node[data-id="Node_Greeting"]');
  const shop = page.locator('.react-flow__node[data-id="Node_Shop"]');
  const card = greeting.locator(".dlg-node");
  const blueStripe = "rgb(61, 90, 128)";
  await expect(card).toHaveCSS("border-left-color", blueStripe);
  const expectHighlight = async (on: typeof greeting, off: typeof greeting) => {
    await expect(on.locator(".dlg-node")).toHaveCSS("border-top-color", yellow);
    await expect(off.locator(".dlg-node")).toHaveCSS("border-top-color", plain);
  };

  await shop.click();
  await expectHighlight(shop, greeting);
  await details.getByLabel("Speaker (required)").fill("Innkeeper");

  await greeting.click();
  await expectHighlight(shop, greeting);
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await expectHighlight(shop, greeting);

  const before = await positions(page);
  const box = (await greeting.locator(".dlg-node__heading").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 60, { steps: 8 });
  await page.mouse.up();
  const after = await positions(page);
  expect(after.Node_Greeting).not.toEqual(before.Node_Greeting);
  expect(after.Node_Shop).toEqual(before.Node_Shop);
  await expectHighlight(shop, greeting);

  await details.getByRole("button", { name: "Apply to Markdown", exact: true }).click();
  await expect(page.locator("#parse-status")).toHaveText("Graph edits pending");
  await expectHighlight(shop, greeting);
  await greeting.click();
  await expectHighlight(greeting, shop);
  await expect(card).toHaveCSS("border-left-color", blueStripe);
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await expect(card).toHaveCSS("border-top-color", plain);
  await expect(card).toHaveCSS("border-left-color", blueStripe);
});

test("← Projects goes straight home when nothing is unsaved", async ({ page }) => {
  const dialogs = recordDialogs(page);
  await register(page);
  await createProject(page);
  await parse(page);
  await save(page);
  await backLink(page).click();
  await expectHome(page);
  expect(dialogs).toEqual([]);
});

test("Cancel and Escape stay on the project with the edit and focus intact", async ({ page }) => {
  const dialogs = recordDialogs(page);
  const { edited } = await savedProjectWithEdit(page);
  await backLink(page).click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveButton(page, "Cancel").click();
  await expect(leaveDialog(page)).toBeHidden();
  await expect(backLink(page)).toBeFocused();

  await backLink(page).click();
  await expect(leaveDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(leaveDialog(page)).toBeHidden();
  await expect(backLink(page)).toBeFocused();

  expect(page.url()).toContain("/projects/");
  await expect(page.locator("#markdown-source")).toHaveValue(edited);
  await expect(page.locator("#save-status")).toHaveText("Unsaved changes");
  expect(dialogs).toEqual([]);
});

test("Discard changes goes home without a browser prompt and drops the edit", async ({ page }) => {
  const dialogs = recordDialogs(page);
  const { url } = await savedProjectWithEdit(page);
  await backLink(page).click();
  await leaveButton(page, "Discard changes").click();
  await expectHome(page);
  expect(dialogs).toEqual([]);
  await reopen(page, url);
  await expect(page.locator("#markdown-source")).toHaveValue(markdown);
});

test("Save and leave stores text, positions, and graph edits without parsing again", async ({ page }) => {
  const dialogs = recordDialogs(page);
  await register(page);
  const { url } = await createProject(page);
  await parse(page);
  await save(page);
  const moved = await dragNode(page);
  await page.locator("#connections-summary").click();
  await page.locator("#connection-from").fill("Node_Greeting");
  await page.locator("#connection-to").fill("Node_Shop");
  await page.locator("#connection-kind").selectOption("jump");
  await page.getByRole("button", { name: "+ Connect nodes", exact: true }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  expect(await page.locator("#markdown-source").inputValue()).toBe(markdown);

  const parses: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/sync")) parses.push(request.url()); });
  await backLink(page).click();
  await leaveButton(page, "Save and leave").click();
  await expectHome(page);
  expect(dialogs).toEqual([]);
  expect(parses).toEqual([]);

  await reopen(page, url);
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  expect(await page.locator("#markdown-source").inputValue()).toContain("<<jump: Node_Shop>>");
  await expect.poll(() => positions(page)).toEqual(moved);
});

test("the dialog locks while saving, including Escape", async ({ page }) => {
  await savedProjectWithEdit(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/save", async route => { await gate; await route.continue(); });
  await backLink(page).click();
  await leaveButton(page, "Save and leave").click();
  for (const name of ["Save and leave", "Discard changes", "Cancel"]) {
    await expect(leaveButton(page, name)).toBeDisabled();
  }
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(leaveDialog(page)).toBeVisible();
  release();
  await expectHome(page);
});

test("Save and leave shows a stale save and keeps the text on the page", async ({ page, context }) => {
  const { url, edited } = await savedProjectWithEdit(page);
  const other = await context.newPage();
  await reopen(other, url);
  await other.locator("#markdown-source").fill(markdown.replace("Welcome, traveler.", "Saved elsewhere."));
  await save(other);
  await other.close();

  await backLink(page).click();
  await leaveButton(page, "Save and leave").click();
  await expect(leaveDialog(page)).toBeHidden();
  await expect(page.locator("#conflict-message")).toContainText("was saved after you opened this project");
  await expect(page.locator("#markdown-source")).toHaveValue(edited);
  expect(page.url()).toBe(url);
  await expect(page.getByRole("button", { name: "Copy my Markdown", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load latest version", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Account:/ })).toBeEnabled();
});

test("a modified click on ← Projects opens a new tab and leaves the page alone", async ({ page, context }) => {
  const { url, edited } = await savedProjectWithEdit(page);
  const opened = context.waitForEvent("page");
  await backLink(page).click({ modifiers: ["ControlOrMeta"] });
  const home = await opened;
  await expectHome(home);
  await home.close();
  await expect(leaveDialog(page)).toBeHidden();
  expect(page.url()).toBe(url);
  await expect(page.locator("#markdown-source")).toHaveValue(edited);
});

test("register, create, parse, drag, save, and reload a project without dialogs", async ({ page }) => {
  const dialogs: string[] = [];
  const errors: string[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  page.on("pageerror", error => errors.push(error.message));
  await register(page);
  await createProject(page);
  await parse(page);
  const moved = await dragNode(page);
  await save(page);
  await page.reload();
  await expect(page.locator("#markdown-source")).toHaveValue(markdown);
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await expect.poll(() => positions(page)).toEqual(moved);
  await expect(page.locator("#save-status")).toHaveText("Saved");
  expect(dialogs).toEqual([]);
  expect(errors).toEqual([]);
});

test("rejects a stale save and keeps the second page's text", async ({ page, context }) => {
  await register(page);
  const project = await createProject(page);
  await parse(page);
  await save(page);
  const second = await context.newPage();
  await second.goto(project.url);
  await expect(second.locator("#markdown-source")).toHaveValue(markdown);
  const firstEdit = markdown.replace("Welcome, traveler.", "Saved by the first page.");
  const secondEdit = markdown.replace("Welcome, traveler.", "Keep the second page's edits.");
  await page.locator("#markdown-source").fill(firstEdit);
  await second.locator("#markdown-source").fill(secondEdit);
  await save(page);
  const rejected = second.waitForResponse(response =>
    response.url().endsWith("/save") && response.request().method() === "PUT");
  await second.getByRole("button", { name: "Save", exact: true }).click();
  expect((await rejected).status()).toBe(409);
  await expect(second.locator("#conflict-message")).toHaveText(
    "Version 3 was saved after you opened this project. Your text is still here. Copy your Markdown, then load the latest version.");
  await expect(second.locator("#markdown-source")).toHaveValue(secondEdit);
  await page.reload();
  await expect(page.locator("#markdown-source")).toHaveValue(firstEdit);
});

test("returns to the requested project after login and hides it from another account", async ({ page, browser, baseURL }) => {
  const account = await register(page);
  const project = await createProject(page);
  const guest = await browser.newContext({ baseURL });
  try {
    const visitor = await guest.newPage();
    await visitor.goto(project.url);
    await expect(visitor).toHaveURL(/\/login\/\?next=/);
    expect(new URL(visitor.url()).searchParams.get("next")).toBe(new URL(project.url).pathname);
    await visitor.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(visitor.locator("#email-error")).toHaveText("Enter your email.");
    await visitor.getByLabel("Email", { exact: true }).fill(account.email);
    await visitor.getByLabel("Password", { exact: true }).fill("not-the-password");
    await visitor.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(visitor.getByRole("alert")).toHaveText("Invalid email or password.");
    await visitor.getByLabel("Password", { exact: true }).fill(account.password);
    const loginResponse = visitor.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/v1/auth/login" && response.request().method() === "POST");
    await visitor.getByRole("button", { name: "Log in", exact: true }).click();
    expect((await loginResponse).status()).toBe(204);
    await expect(visitor).toHaveURL(project.url);
    await expect(visitor.getByRole("heading", { name: project.name, exact: true })).toBeVisible();
    await visitor.getByRole("button", { name: /^Account:/ }).click();
    await visitor.getByRole("button", { name: "Log out", exact: true }).click();
    await register(visitor);
    const denied = await visitor.goto(project.url);
    expect(denied!.status()).toBe(403);
    await expect(visitor.getByRole("heading", { name: "Access denied", exact: true })).toBeVisible();
    await expect(visitor.locator("body")).toContainText("You are not a member of this project's team.");
    await expect(visitor.locator("#markdown-source")).toHaveCount(0);
    expect(await visitor.content()).not.toContain(project.name);
  } finally {
    await guest.close();
  }
});

test("a save after the sign-in cookie is gone asks to sign in and keeps the text", async ({ page, context }) => {
  const account = await register(page);
  const { url } = await createProject(page);
  await parse(page);
  await save(page);
  const edited = markdown.replace("Welcome, traveler.", "Typed after signing out.");
  await page.locator("#markdown-source").fill(edited);
  await context.clearCookies({ name: "se1_neon_token" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("#editor-alert-text")).toContainText("You are signed out. Your text is still here.");
  await expect(page.locator("#markdown-source")).toHaveValue(edited);
  expect(page.url()).toBe(url);

  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Sign in in a new tab", exact: true }).click();
  const login = await opened;
  await login.getByLabel("Email", { exact: true }).fill(account.email);
  await login.getByLabel("Password", { exact: true }).fill(account.password);
  await login.getByRole("button", { name: "Log in", exact: true }).click();
  await expectHome(login);
  await login.close();
  await save(page);
  await reopen(page, url);
  await expect(page.locator("#markdown-source")).toHaveValue(edited);
});

test("warns on close after only dragging a node and stops warning after saving", async ({ page }) => {
  await register(page);
  await createProject(page);
  await parse(page);
  await save(page);
  await dragNode(page);
  await expect(page.locator("#markdown-source")).toHaveValue(markdown);
  const prompt = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await prompt;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  expect(page.isClosed()).toBe(false);
  await save(page);
  const unexpected: string[] = [];
  page.on("dialog", async next => { unexpected.push(next.type()); await next.accept(); });
  const closed = page.waitForEvent("close");
  await page.close({ runBeforeUnload: true });
  await closed;
  expect(unexpected).toEqual([]);
});

async function openFind(page: Page) {
  await register(page);
  await createProject(page);
  await parse(page);
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  return page.getByRole("textbox", { name: "Search dialogue" });
}

test("US-21 lists all literal matches grouped by kind and line", async ({ page }) => {
  const field = await openFind(page);
  await field.fill("shop");
  await expect(page.locator(".search-summary")).toHaveText("1 of 4");
  await expect(page.locator(".search-result")).toHaveCount(4);
  await expect(page.locator(".search-band")).toHaveText(["Dialogue1", "Choices1", "Nodes2"]);
  await page.getByRole("button", { name: "Match case" }).click();
  await expect(page.locator(".search-summary")).toHaveText("1 of 2");
  await page.locator(".search-band").first().click();
  await expect(page.locator(".search-result")).toHaveCount(1);
});

test("US-21 selecting and stepping reveal the exact source occurrence and card", async ({ page }) => {
  const field = await openFind(page);
  await field.fill("shop");
  await page.locator('[data-kind="Nodes"] .search-result').first().click();
  await expect(page.locator(".search-highlight mark.current")).toHaveText("Shop");
  await expect(page.locator("#source-selection")).toContainText("Ln 5, Col 29");
  await expect(page.locator(".search-highlight mark")).toHaveCount(4);
  await expect(page.locator(".search-ruler i")).toHaveCount(3);
  await expect(page.locator(".node-edit-panel")).toBeHidden();
  await field.press("Shift+Enter");
  await expect(page.locator(".dlg-edge-label mark.current")).toHaveText("shop");
  await expect(page.locator(".node-hit-count")).toHaveText(["3", "1"]);
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await page.locator('.react-flow__node[data-id="Node_Shop"]').click();
  await expect(page.locator(".node-edit-panel")).toBeVisible();
  const row = page.locator('[data-kind="Choices"] .search-result');
  await row.click();
  await expect(page.locator(".node-edit-panel")).toBeHidden();
  await expect(page.getByRole("button", { name: "Delete selected", exact: true })).toBeDisabled();
  await row.press("Delete");
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
});

test("US-21 shows no matches, clears the query and returns focus on Escape", async ({ page }) => {
  const field = await openFind(page);
  await field.fill("shop");
  await field.press("ControlOrMeta+f");
  await page.keyboard.type("moonstone");
  await expect(field).toHaveValue("moonstone");
  await expect(page.getByText("No matches", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fit matches" })).toHaveCount(0);
  await page.locator("#markdown-source").fill(markdown + "Merchant: Found the moonstone.");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await page.locator(".search-result").click();
  await expect(page.locator(".search-highlight mark.current")).toHaveText("moonstone");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(field).toHaveValue("");
  await field.press("Escape");
  await expect(page.getByRole("button", { name: "Find in dialogue" })).toBeFocused();
});

test("US-21 finds incoming references without opening the node editor", async ({ page }) => {
  await openFind(page);
  const refs = page.getByRole("button", { name: "2 references · Find references to Node_Greeting" });
  await refs.hover();
  await expect(page.locator(".dlg-edge-label.incoming")).toHaveCount(1);
  await refs.click();
  await expect(page.getByRole("textbox", { name: "Search dialogue" })).toHaveValue("Node_Greeting");
  await expect(page.locator('[data-kind="Nodes"] .search-result')).toHaveCount(3);
  await expect(page.locator(".node-edit-panel")).toBeHidden();
});

test("US-21 graph-only matches retain their location after Parse", async ({ page }) => {
  const field = await openFind(page);
  await field.press("Escape");
  await page.locator('.react-flow__node[data-id="Node_Shop"]').click();
  await page.getByLabel("Dialogue (required)").fill("Check the ledger.");
  await page.getByRole("button", { name: "Apply to Markdown" }).click();
  await page.getByRole("button", { name: "Close node details" }).click();
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  await field.fill("ledger");
  await page.locator(".search-result").click();
  await expect(page.getByTitle("Not in the Markdown yet")).toBeVisible();
  await expect(page.locator(".node-not-parsed")).toHaveText("Not parsed");
  await expect(page.locator("#parse-button[data-pending]")).toBeVisible();
  await expect(page.locator(".search-node .dlg-node__line mark")).toHaveText("ledger");
  await expect(page.locator("#markdown-source")).toHaveValue(markdown);
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await expect(page.locator(".search-location")).toHaveText("Line 8");
  await expect(page.locator(".search-highlight mark.current")).toHaveText("ledger");
  await expect(page.locator(".node-not-parsed, #parse-button[data-pending]")).toHaveCount(0);
});

test("leaving through the account menu can cancel or save an unapplied node edit before logout", async ({ page }) => {
  const user = await register(page);
  const project = await createProject(page);
  await parse(page);
  await save(page);
  await page.locator('.react-flow__node[data-id="Node_Shop"]').click();
  const dialogue = page.getByLabel("Dialogue (required)");
  await dialogue.fill("Keep the ledger.");
  const account = page.getByRole("button", { name: /^Account:/ });
  const logout = page.getByRole("button", { name: "Log out", exact: true });
  await expect(logout).toBeHidden();
  await account.click();
  await logout.click();
  const dialog = page.getByRole("dialog", { name: "Save changes before logging out?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(account).toBeFocused();
  await expect(dialogue).toHaveValue("Keep the ledger.");
  await account.click();
  await logout.click();
  await dialog.getByRole("button", { name: "Save and log out" }).click();
  await expect(page).toHaveURL(/accounts\/login/);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", {name:"Log in",exact:true}).click();
  await expectHome(page);
  await reopen(page, project.url);
  await expect(page.locator("#markdown-source")).toHaveValue(/Keep the ledger\./);
});

test("discard and log out keeps the last saved version", async ({ page }) => {
  const user = await register(page);
  const { url } = await createProject(page);
  await parse(page);
  await save(page);
  await page.locator("#markdown-source").fill(markdown.replace("Welcome, traveler.", "Discard this change."));
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await page.getByRole("button", { name: "Discard and log out" }).click();
  await expect(page).toHaveURL(/accounts\/login/);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expectHome(page);
  await reopen(page, url);
  await expect(page.locator("#markdown-source")).toHaveValue(markdown);
});

const merchant = readFileSync(new URL("../../fixtures/merchant.md", import.meta.url), "utf8");

function merchantLine(fragment: string) {
  const line = merchant.split("\n").findIndex(text => text.includes(fragment)) + 1;
  expect(line, fragment).toBeGreaterThan(0);
  return line;
}

async function openMerchantSearch(page: Page) {
  await register(page);
  await createProject(page);
  await page.locator("#markdown-source").fill(merchant);
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  return page.getByRole("textbox", { name: "Search dialogue" });
}

test("merchant search centers readable results and resets Markdown scrolling for a match near the line start", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const field = await openMerchantSearch(page);
  const graph = page.locator("#graph-root");
  const status = page.locator(".search-summary");
  const source = page.locator("#markdown-source");
  async function expectFocus(count: number, id: string) {
    await expect(status).toHaveText(`${count} of 4`);
    const node = graph.locator(`.react-flow__node[data-id="${id}"] .search-node`);
    await expect(node).toBeVisible();
    await expect.poll(() => node.evaluate(card => {
      const viewport = card.closest(".react-flow")!.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const zoom = box.width / (card as HTMLElement).offsetWidth;
      return {
        inside: box.left >= viewport.left && box.right <= viewport.right &&
          box.top >= viewport.top && box.bottom <= viewport.bottom,
        centered: Math.abs(box.left + box.right - viewport.left - viewport.right) < 4 &&
          Math.abs(box.top + box.bottom - viewport.top - viewport.bottom) < 4,
        readable: zoom >= 1 && zoom * parseFloat(getComputedStyle(card.querySelector(".dlg-node__preview")!).fontSize) >= 11,
      };
    })).toEqual({ inside: true, centered: true, readable: true });
  }
  await field.fill("gold");
  await expectFocus(1, "Node_Merchant_Greeting");
  const choice = page.locator('[data-kind="Choices"] .search-result');
  await expect(choice.locator(".snippet")).toHaveText("I'll buy the enchanted dagger (50 Gold).");
  expect(await choice.locator("mark.current").evaluate(mark => {
    const row = mark.closest(".search-result")!.getBoundingClientRect();
    const box = mark.getBoundingClientRect();
    return box.width > 0 && box.left >= row.left && box.right <= row.right;
  })).toBe(true);
  const graphBox = (await graph.boundingBox())!;
  const edgeHit = (await graph.locator(".dlg-edge-label mark.current").boundingBox())!;
  expect(edgeHit.x + edgeHit.width).toBeLessThanOrEqual(graphBox.x + graphBox.width);

  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await expect.poll(() => graph.locator(".react-flow__viewport").evaluate(el =>
    new DOMMatrixReadOnly(getComputedStyle(el).transform).a)).toBeLessThan(1);
  await choice.click();
  await expectFocus(1, "Node_Merchant_Greeting");
  await field.press("Enter");
  await expectFocus(2, "Node_Merchant_Greeting");
  await page.getByRole("button", { name: "Next match" }).click();
  await expectFocus(3, "Node_Buy_Dagger");
  await field.press("ArrowDown");
  await expectFocus(4, "Node_Buy_Dagger");
  await field.press("Escape");
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  await expectFocus(4, "Node_Buy_Dagger");

  await field.fill("Node_Buy_Dagger");
  await expect(page.locator("#source-selection")).toContainText(`Ln ${merchantLine("#line:chc_mrc_001")},`);
  await expect.poll(() => source.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  const mark = (await page.locator(".search-highlight mark.current").boundingBox())!;
  const layer = (await page.locator(".search-highlight").boundingBox())!;
  expect(Math.abs(mark.x + mark.width - layer.x - layer.width)).toBeLessThan(2);
  await field.press("Enter");
  await expect(page.locator("#source-selection")).toContainText(`Ln ${merchantLine("# Node_Buy_Dagger")},`);
  await expect.poll(() => source.evaluate(el => el.scrollLeft)).toBe(0);

  await field.fill("Node_Exit");
  const endLine = merchantLine("<!-- end: Node_Exit -->");
  await page.locator('[data-kind="Nodes"] .search-result').filter({ hasText: "end: Node_Exit" }).click();
  await expect(page.locator("#source-selection")).toContainText(`Ln ${endLine},`);
  await expect(graph.locator('[data-id="Node_Exit"] .search-node .dlg-node__end')).toHaveText("END");
});

test("merchant edge labels remain clear of cards and other labels in both layouts and rotations", async ({ page }) => {
  const field = await openMerchantSearch(page);
  await field.fill("gold");
  await expect(page.locator(".dlg-edge-label")).toHaveCount(11);
  const amulet = page.locator('.dlg-edge-label[data-edge-id="Node_Merchant_Greeting:choice:1"]');
  const wordRects = await amulet.evaluate(el => {
    const word = "has_stolen_amulet";
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = walker.nextNode();
    while (text && !text.textContent!.includes(word)) text = walker.nextNode();
    if (!text) throw new Error(`No text node contains ${word}.`);
    const start = text.textContent!.indexOf(word);
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + word.length);
    return range.getClientRects().length;
  });
  expect(wordRects).toBe(1);
  await page.locator("#view-summary").click();
  for (const direction of ["horizontal", "vertical"]) {
    await page.locator("#graph-layout").selectOption(direction);
    for (const rotated of [false, true]) {
      await page.locator("#rotate-edge-labels").setChecked(rotated);
      const card = page.locator('.react-flow__node[data-id="Node_Merchant_Greeting"]');
      await expect(card.locator(direction === "vertical" ? ".react-flow__handle-bottom" : ".react-flow__handle-right")).toBeVisible();
      const choice = page.locator('.dlg-edge-label[data-edge-id="Node_Merchant_Greeting:choice:0"]');
      if (rotated) await expect(choice).toHaveAttribute("style", /rotate\(-90deg\)/);
      else await expect(choice).not.toHaveAttribute("style", /rotate\(/);
      await expect(page.locator(".dlg-edge-label")).toHaveCount(11);
      await expect.poll(() => page.locator(".dlg-canvas").evaluate(canvas => {
        const labels = Array.from(canvas.querySelectorAll(".dlg-edge-label"));
        const cards = Array.from(canvas.querySelectorAll(".dlg-node"));
        return labels.flatMap((label, i) => {
          const a = label.getBoundingClientRect();
          return [...cards, ...labels.slice(i + 1)].filter(other => {
            const b = other.getBoundingClientRect();
            return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
          }).map(other => [label.textContent, other.textContent]);
        });
      })).toEqual([]);
    }
  }
});

test("Playtest follows the selected reply, ends and restarts the unsaved dialogue", async ({ page }) => {
  await register(page);
  await createProject(page);
  const script = [
    "<!-- start: Shop -->", "<!-- end: Exit -->", "[var: global integer coins = 5]",
    "# Shop", "Seller: Welcome.", "Seller: Choose a map.",
    '* [if coins > 5] "Buy the atlas" -> Exit', '* "Buy the map" -> Exit', "[effect: coins -= 5]",
    "# Exit", "Seller: Thanks!",
  ].join("\n");
  const source = page.locator("#markdown-source");
  const panel = page.getByRole("complementary", { name: "Playtest" });
  await source.fill(script);
  await page.getByRole("button", { name: "Playtest", exact: true }).click();
  await expect(panel.getByRole("log")).toContainText("Welcome.");
  await panel.press("Enter");
  await expect(panel.getByRole("button", { name: /Buy the atlas/ })).toBeDisabled();
  const buy = panel.getByRole("button", { name: /1 Buy the map/ });
  await buy.hover();
  await expect(page.locator('[data-id="Exit"] .play-preview')).toBeVisible();
  await buy.click();
  await expect(panel.getByRole("log")).toContainText("Thanks!");
  await expect(page.locator('[data-id="Exit"] .play-current')).toContainText("CURRENT");
  await expect(page.locator('[data-id="Shop"] .play-visited')).toContainText("Visited");
  await expect(panel.getByText("Dialogue ended", { exact: true })).toBeVisible();
  const value = panel.locator(".pt-variable").filter({ hasText: "coins" }).locator(".pt-value strong");
  await expect(value).toHaveText("0");
  await panel.getByRole("button", { name: "Play again" }).click();
  await expect(value).toHaveText("5");
  await expect(panel.getByRole("log")).not.toContainText("Thanks!");
  await expect(page.locator('[data-id="Shop"] .play-current')).toBeVisible();
  await expect(page.locator(".play-visited")).toHaveCount(0);
  await expect(source).toHaveValue(script);
  await panel.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator(".play-current")).toHaveCount(0);
  await expect(page.locator("#save-status")).toHaveText("Unsaved changes");
});

test("Playtest reports the broken choice and can recheck the corrected text", async ({ page }) => {
  await register(page);
  await createProject(page);
  const invalid = '<!-- start: Gate -->\n# Gate\n* "Take the bridge" -> Missing';
  const source = page.locator("#markdown-source");
  const panel = page.getByRole("complementary", { name: "Playtest" });
  await source.fill(invalid);
  await page.getByRole("button", { name: "Check continuity" }).click();
  await expect(page.locator("#diagnostics")).toContainText("Missing");
  await page.getByRole("button", { name: "Playtest", exact: true }).click();
  await expect(panel.getByRole("alert")).toHaveText("Playtest can't start");
  const issue = panel.getByRole("button", { name: /Line 3.*Take the bridge.*Missing.*In Gate/ });
  await issue.click();
  await expect(source).toBeFocused();
  await expect(panel.getByRole("log")).toHaveCount(0);
  await source.fill(invalid + "\n# Missing\nGuide: Across the bridge.");
  await panel.getByRole("button", { name: "Check again" }).click();
  await panel.getByRole("button", { name: /Take the bridge/ }).click();
  await expect(panel.getByRole("log")).toContainText("Across the bridge.");
  await expect(panel.getByText("Dialogue ended", { exact: true })).toBeVisible();
});
