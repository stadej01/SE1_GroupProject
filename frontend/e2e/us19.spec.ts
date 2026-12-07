import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const source = [
  "<!-- start: A -->",
  "# A",
  "Narrator: Hello.",
  '* "Go to B" -> B',
  "",
  "# B",
  "Narrator: Goodbye."
].join("\n");

const colors = {
  default: "rgb(127, 143, 161)",
  blue: "rgb(61, 90, 128)",
  red: "rgb(178, 58, 72)",
  green: "rgb(79, 121, 66)",
  purple: "rgb(107, 78, 155)"
};

function node(page: Page, id: string) {
  return page.locator(`.react-flow__node[data-id="${id}"]`);
}

function nodeColor(page: Page, id: string) {
  return node(page, id).locator(".dlg-node");
}

function nodeEditor(page: Page) {
  return page.locator("#node-edit-form");
}

async function setup(page: Page) {
  // Use a unique account and a real project, not the anonymous draft editor.
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(`us19-${randomUUID()}@example.com`);
  await page.getByLabel("Display name").fill("US19 tester");
  await page.getByLabel("Password", { exact: true }).fill("Project-browser-42!");
  await page.getByLabel("Password confirmation").fill("Project-browser-42!");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();

  const name = `US19 ${randomUUID()}`;
  await page.getByRole("button", { name: "New project", exact: true }).first().click();
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.locator("#markdown-source")).toBeEnabled();
  const url = page.url();

  await page.locator("#markdown-source").fill(source);
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.locator("#parse-status")).toHaveText("In sync");
  return url;
}

async function applyColor(page: Page, value: string) {
  const editor = nodeEditor(page);
  await editor.getByRole("button", { name: "+ Add field", exact: true }).click();
  // The fixture has no extra metadata fields before color is assigned.
  const row = editor.locator(".node-extra-row");
  await expect(row).toHaveCount(1);
  await row.getByLabel("Field name").fill("color");
  await row.getByLabel("Field value").fill(value);
  await editor.getByRole("button", { name: "Apply to Markdown", exact: true }).click();
}

async function changeColor(page: Page, value: string) {
  const editor = nodeEditor(page);
  const row = editor.locator(".node-extra-row");
  await expect(row).toHaveCount(1);
  await expect(row.getByLabel("Field name")).toHaveValue("color");
  await row.getByLabel("Field value").fill(value);
  await editor.getByRole("button", { name: "Apply to Markdown", exact: true }).click();
}

// AC1: Assign color to a dialogue node
test("US-19 AC1: assigns selected color to dialogue node", async ({ page }) => {
  await setup(page);
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.default);
  await expect(nodeColor(page, "B")).toHaveCSS("border-left-color", colors.default);

  await node(page, "A").click();
  await applyColor(page, "red");

  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.red);
  await expect(nodeColor(page, "B")).toHaveCSS("border-left-color", colors.default);
});

// AC2: Save color and reopen the project through the project storage path
test("US-19 AC2: retains assigned color after saving and reopening project", async ({ page }) => {
  const url = await setup(page);
  await node(page, "A").click();
  await applyColor(page, "purple");
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.purple);

  // Save commits pending graph edits as Markdown, even without manual Parse.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("#save-status")).toHaveText("Saved");
  await expect(page.locator("#parse-status")).toHaveText("In sync");
  await expect(page.locator("#markdown-source")).toHaveValue(/@color: purple/);

  await page.getByRole("link", { name: "← Projects", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
  await page.goto(url);
  await expect(page.locator("#markdown-source")).toBeEnabled();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator("#markdown-source")).toHaveValue(/@color: purple/);
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.purple);
  await expect(nodeColor(page, "B")).toHaveCSS("border-left-color", colors.default);
});

// AC3: Replace an existing color
test("US-19 AC3: replaces previously assigned node color", async ({ page }) => {
  await setup(page);
  await node(page, "A").click();
  await applyColor(page, "red");
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.red);

  await changeColor(page, "blue");
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.blue);
  await expect(nodeColor(page, "B")).toHaveCSS("border-left-color", colors.default);

  // Parse must also preserve the replacement, not the old color.
  await page.getByRole("button", { name: "Parse Markdown" }).click();
  await expect(page.locator("#parse-status")).toHaveText("In sync");
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.blue);
  const markdown = await page.locator("#markdown-source").inputValue();
  expect(markdown).toContain("@color: blue");
  expect(markdown).not.toContain("@color: red");
});

// AC4: Reject an invalid color, keep the previous color and report an error
test("US-19 AC4: rejects invalid custom color and preserves current color", async ({ page }) => {
  await setup(page);
  await node(page, "A").click();
  await applyColor(page, "green");
  await expect(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.green);

  await changeColor(page, "not-a-color");

  // Soft assertions report both failures if the implementation accepts the value.
  await expect.soft(nodeColor(page, "A")).toHaveCSS("border-left-color", colors.green);
  const error = page.locator("#node-edit-error");
  await expect.soft(error).toBeVisible();
  await expect.soft(error).toHaveText(/(?:invalid.*color|color.*invalid|unsupported.*color|color.*not supported)/i);
  await expect(nodeColor(page, "B")).toHaveCSS("border-left-color", colors.default);
});
