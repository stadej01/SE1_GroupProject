import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

async function resetLinkFor(email: string, origin: string) {
  const inbox = process.env.E2E_EMAIL_DIR;
  if (!inbox) throw new Error("Set E2E_EMAIL_DIR to the isolated Django server's mail directory.");
  for (const name of await readdir(inbox)) {
    const content = await readFile(join(inbox, name), "utf8");
    for (const message of content.split(/^-{79}\r?$/m)) {
      if (!message.split(/\r?\n/).includes(`To: ${email}`)) continue;
      const address = message.match(/^https?:\/\/\S+\/accounts\/reset\/[^\s]+/m)?.[0];
      if (address && new URL(address).origin === origin) return address;
    }
  }
  throw new Error("No reset message for this registration was found in the local mail directory.");
}

async function registerAndRequestReset(page: Page) {
  const email = `reset-${randomUUID()}@example.com`;
  const original = "Original-chapter-39!";
  await page.goto("/accounts/login/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Display name").fill("Writer");
  await page.getByLabel("Password", { exact: true }).fill(original);
  await page.getByLabel("Password confirmation").fill(original);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  return { email, original, link: await resetLinkFor(email, new URL(page.url()).origin) };
}

test("a malformed login email shows an error at the email field", async ({ page }) => {
  await page.goto("/accounts/login/");
  const email = page.getByLabel("Email", { exact: true });
  for (const malformed of ["broken-address", "writer@", "writer@example"]) {
    await email.fill(malformed);
    await page.getByLabel("Password", { exact: true }).fill("Private-test-password");
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#email-error")).toHaveText("Enter an email address like name@example.com.");
    await expect(email).toBeFocused();
    await expect(page.locator("#login-error")).toBeHidden();
    await email.fill("writer@example.com");
    await expect(page.locator("#email-error")).toBeHidden();
  }
});

test("rejected login keeps the email and clears and focuses the password", async ({ page }) => {
  await page.goto("/accounts/login/");
  const email = page.getByLabel("Email", { exact: true });
  const password = page.getByLabel("Password", { exact: true });
  await email.fill("missing-writer@example.com");
  await password.fill("Wrong-password-41!");
  const eye = page.getByRole("button", { name: "Show password", exact: true });
  await eye.click();
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Invalid email or password.");
  await expect(email).toHaveValue("missing-writer@example.com");
  await expect(password).toHaveValue("");
  await expect(password).toHaveAttribute("type", "password");
  await expect(eye).toHaveAttribute("aria-pressed", "false");
  await expect(password).toBeFocused();
});

test("login uses the same card and full-width action as password reset", async ({ page }) => {
  await page.goto("/accounts/login/");
  const login = page.getByRole("button", { name: "Log in", exact: true });
  const password = page.getByLabel("Password", { exact: true });
  const [action, input, card] = await Promise.all([login.boundingBox(), password.boundingBox(), page.locator("main section").boundingBox()]);
  expect(action!.width).toBeCloseTo(input!.width, 0);
  const eye = page.getByRole("button", { name: "Show password", exact: true });
  await eye.click();
  await expect(password).toHaveAttribute("type", "text");
  await eye.click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  const reset = await page.locator("main section").boundingBox();
  expect(reset!.x).toBeCloseTo(card!.x, 0);
  expect(reset!.width).toBeCloseTo(card!.width, 0);
});

test("a writer corrects only the confirmation and signs in with the new password", async ({ page }) => {
  const { email, original, link } = await registerAndRequestReset(page);
  const replacement = "Revised-chapter-52!";
  await page.goto(link);
  const first = page.getByLabel("New password", { exact: true });
  const second = page.getByLabel("Confirm new password", { exact: true });
  const submit = page.getByRole("button", { name: "Save new password" });
  await first.fill(replacement);
  await second.fill(original);
  await submit.click();
  await expect(page.getByText("The two passwords do not match.")).toBeVisible();
  await expect(first).toHaveValue(replacement);
  await expect(second).toHaveValue(original);
  await expect(second).toBeFocused();
  await second.fill(replacement);
  await submit.click();
  await expect(page.getByRole("heading", { name: "Password changed", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Log in" }).click();
  await expect(page.getByRole("status")).toHaveText("Password changed. Log in with the new one.");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(replacement);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
});

test("two open reset forms produce one password change when submitted together", async ({ page, browser }) => {
  const { email, original, link } = await registerAndRequestReset(page);
  const other = await browser.newContext();
  try {
    const pages = [page, await other.newPage()];
    const passwords = [original, "Another-chapter-84!"];
    await Promise.all(pages.map(async (tab, index) => {
      await tab.goto(link);
      await tab.getByLabel("New password", { exact: true }).fill(passwords[index]);
      await tab.getByLabel("Confirm new password", { exact: true }).fill(passwords[index]);
    }));
    await Promise.all(pages.map(tab => tab.getByRole("button", { name: "Save new password" }).click()));
    const titles = await Promise.all(pages.map(tab => tab.getByRole("heading", { level: 1 }).innerText()));
    expect([...titles].sort()).toEqual(["Password changed", "This link has expired"]);
    const winner = titles.indexOf("Password changed");
    const login = pages[winner];
    await login.getByRole("link", { name: "Log in" }).click();
    await login.getByLabel("Email", { exact: true }).fill(email);
    await login.getByLabel("Password", { exact: true }).fill(passwords[winner]);
    await login.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(login.getByRole("navigation", { name: "Workspace" })).toBeVisible();
  } finally {
    await other.close();
  }
});
