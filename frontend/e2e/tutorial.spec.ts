import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const answers = Array.from({ length: 7 }, (_, index) =>
  readFileSync(new URL(`../../fixtures/tutorial/lesson-${index + 1}.md`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n"),
);
const custom = "# My_Gate\nScout: Welcome.\nScout: Follow the lantern.";
const badMarkdown = "???";
const missingTarget = answers[1] + '* "Walk on." -> Missing_Tutorial_Node\n';
const goalCounts = [3, 2, 4, 3, 3, 3, 3];

async function enterTutorial(page: Page) {
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(`tutorial-${randomUUID()}@example.com`);
  await page.getByLabel("Display name").fill("Tutorial tester");
  await page.getByLabel("Password", { exact: true }).fill("Tutorial-browser-42!");
  await page.getByLabel("Password confirmation").fill("Tutorial-browser-42!");
  await page.getByRole("button", { name: "Create account", exact: true }).click();

  const tutorial = page.getByRole("link", { name: "Tutorial", exact: true });
  await expect(tutorial).toBeVisible();
  await tutorial.click();
  await expect(page.getByRole("heading", { name: "Tutorial", exact: true })).toBeVisible();
  return tutorial;
}

function tutorialControls(page: Page) {
  const guide = page.getByRole("complementary", { name: "Syntax guide" });
  return {
    guide,
    source: page.getByRole("textbox", { name: "Markdown" }),
    parse: page.getByRole("button", { name: "Parse Markdown" }),
    graphStatus: page.locator("#parse-status"),
    playtest: page.getByRole("complementary", { name: "Playtest" }),
    lesson: (number: number) => guide.getByRole("button", { name: new RegExp(`^Lesson ${number}:`) }),
    next: guide.getByRole("button", { name: "Next", exact: true }),
    back: guide.getByRole("button", { name: "Back", exact: true }),
    answer: guide.getByRole("button", { name: "Show answer", exact: true }),
    reset: guide.getByRole("button", { name: "Reset", exact: true }),
    goals: guide.getByRole("status"),
  };
}

test("practice keeps separate sheets and completed lessons, with no project save or leave prompt", async ({ page }) => {
  const homeTutorial = await enterTutorial(page);
  const { guide, source, parse, graphStatus, lesson, next, back, answer, reset, goals } = tutorialControls(page);
  const writes: string[] = [];
  const dialogs: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method()) && !/\/(sync|continuity)\/?$/.test(path)) {
      writes.push(`${request.method()} ${path}`);
    }
  });
  page.on("dialog", async dialog => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });

  await expect(guide.getByRole("tab", { name: "Learn" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Practice sheet", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Save|Export JSON)/ })).toHaveCount(0);
  await expect(source).toHaveValue("");
  await expect(reset).toBeDisabled();
  await expect(back).toBeDisabled();

  await source.fill(badMarkdown);
  await parse.click();
  await expect(page.getByRole("heading", { name: /Graph blocked by .* Markdown error/ })).toBeVisible();
  await expect(goals).toHaveText("0 of 3 goals met");
  await next.click();
  await expect(lesson(2)).toHaveAttribute("aria-current", "step");
  await expect(source).toHaveValue(answers[0]);
  await expect(graphStatus).toHaveText("In sync");
  await back.click();
  await expect(source).toHaveValue(badMarkdown);
  await reset.click();
  await expect(source).toHaveValue("");

  await source.pressSequentially(custom);
  await expect(goals).toHaveText("2 of 3 goals met");
  await parse.click();
  await expect(goals).toHaveText("3 of 3 goals met");
  await expect(page.locator('.react-flow__node[data-id="My_Gate"]')).toBeVisible();
  await expect(lesson(1)).toHaveAccessibleName(/completed/);

  await lesson(3).click();
  await expect(source).toHaveValue(answers[1]);
  await source.fill(missingTarget);
  await parse.click();
  await expect(page.locator("#diagnostics")).toContainText("Missing_Tutorial_Node");
  await expect(goals).toHaveText("0 of 4 goals met");
  await lesson(1).click();
  await expect(source).toHaveValue(custom);
  await reset.click();
  await expect(source).toHaveValue("");
  await expect(goals).toHaveText("0 of 3 goals met");
  await expect(lesson(1)).toHaveAccessibleName(/completed/);

  for (const [index, expected] of answers.entries()) {
    const count = goalCounts[index];
    await answer.click();
    await expect(source).toHaveValue(expected);
    await expect(graphStatus).toHaveText("In sync");
    await expect(goals).toHaveText(`${count} of ${count} goals met`);
    await expect(lesson(index + 1)).toHaveAccessibleName(/completed/);
    if (index < answers.length - 1) await next.click();
  }

  const revised = answers[6] + "\n<!-- A note for the next visit. -->";
  await source.fill(revised);
  await source.press("Control+s");
  await page.reload();
  await expect(lesson(7)).toHaveAttribute("aria-current", "step");
  await expect(source).toHaveValue(revised);
  await expect(guide.getByRole("button", { name: /, completed$/ })).toHaveCount(7);

  const lastEdit = revised + "\n<!-- Written just before leaving. -->";
  await source.fill(lastEdit);
  await guide.getByRole("link", { name: "Back to projects" }).click();
  await expect(homeTutorial).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await homeTutorial.click();
  await expect(source).toHaveValue(lastEdit);
  await expect(lesson(7)).toHaveAttribute("aria-current", "step");
  await lesson(2).click();
  await expect(source).toHaveValue(answers[1]);
  expect(dialogs).toEqual([]);
  expect(writes).toEqual([]);
});

test("tutorial Playtest and Find return to the lesson, and the full scene plays to the end", async ({ page }) => {
  await enterTutorial(page);
  const { guide, playtest, lesson, answer, goals } = tutorialControls(page);
  const start = page.getByRole("button", { name: "Playtest", exact: true });
  const close = playtest.getByRole("button", { name: "Close playtest" });
  const proceed = playtest.getByRole("button", { name: "Continue", exact: true });
  const log = playtest.getByRole("log");

  await answer.click();
  await expect(goals).toHaveText("3 of 3 goals met");
  await start.click();
  await expect(playtest.getByRole("alert")).toHaveText("Choose a starting node first");
  await expect(guide).toBeHidden();
  await close.click();
  await expect(lesson(1)).toHaveAttribute("aria-current", "step");

  await lesson(2).click();
  await answer.click();
  await expect(goals).toHaveText("2 of 2 goals met");
  await start.click();
  await expect(log).toContainText("Halt. The market is open to pass holders only.");
  await proceed.click();
  await expect(log).toContainText("A pass costs 20 gold.");
  await close.click();
  await expect(lesson(2)).toHaveAttribute("aria-current", "step");

  await lesson(7).click();
  await answer.click();
  await expect(guide.getByText("The scene is complete.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  await expect(guide).toBeHidden();
  await page.getByRole("textbox", { name: "Search dialogue" }).fill("apple");
  await expect(page.getByRole("region", { name: "Find in dialogue" })
    .getByRole("button", { name: /apple.*Line .*Node_Market/ })).toBeVisible();
  await page.getByRole("button", { name: "Close search" }).click();
  await expect(lesson(7)).toHaveAttribute("aria-current", "step");

  const variable = (name: string) => playtest.locator(".pt-variable").filter({ hasText: name }).locator(".pt-value strong");
  const apple = playtest.getByRole("button", { name: /An apple, please/ });
  await start.click();
  await expect(variable("gold")).toHaveText("30");
  await expect(variable("has_pass")).toHaveText("false");
  await proceed.click();
  await expect(log).toContainText("has_pass == true is false");
  await playtest.getByRole("button", { name: /I'll buy a pass/ }).click();
  await expect(variable("gold")).toHaveText("10");
  await expect(variable("has_pass")).toHaveText("true");
  await expect(log).toContainText("Here is your pass.");
  await proceed.click();
  await expect(log).toContainText("Welcome to the market!");
  await apple.click();
  await expect(variable("gold")).toHaveText("0");
  await expect(apple).toBeDisabled();
  await playtest.getByRole("button", { name: /Back to the gate/ }).click();
  await expect(log.getByText("Halt. The market is open to pass holders only.", { exact: true })).toHaveCount(2);
  await proceed.click();
  await expect(log).toContainText("has_pass == true is true, so jump to Node_Market");
  await expect(apple).toBeDisabled();
  await playtest.getByRole("button", { name: /Nothing today/ }).click();
  await expect(log).toContainText("Safe travels.");
  await expect(playtest.getByRole("status")).toHaveText("Dialogue ended");
  await expect(playtest.getByText("Ended at Node_Farewell", { exact: true })).toBeVisible();
  await close.click();
  await expect(lesson(7)).toHaveAttribute("aria-current", "step");

  const guideTrigger = page.getByRole("button", { name: "Syntax guide", exact: true });
  await guide.getByRole("button", { name: "Close syntax guide" }).click();
  await expect(guideTrigger).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Find in dialogue" }).click();
  await page.getByRole("textbox", { name: "Search dialogue" }).press("Escape");
  await expect(guide).toBeHidden();
  await guideTrigger.click();
  await expect(lesson(7)).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();

  // A lesson opened over an active playtest must be checked against its own sheet.
  await start.click();
  await expect(variable("gold")).toHaveText("30");
  await guideTrigger.click();
  await lesson(5).click();
  await expect(page.locator("#parse-status")).toHaveText("In sync");
  await expect(goals).toHaveText("1 of 3 goals met");
  await expect(lesson(5)).not.toHaveAccessibleName(/completed/);
});
