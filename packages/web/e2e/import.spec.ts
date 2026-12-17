import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

/** Open / Import is a modal window: an unreadable file's message must show inside it, not in a toast behind it. */
test("Open / Import: a file the app can't read says so inside the window", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: /Open \/ Import/ }).click();
  const win = page.locator("dialog.open-window");
  await win.locator("input[type=file]").setInputFiles({ name: "Screenshot_1.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a project") });
  await expect(win.getByRole("alert")).toHaveText("Screenshot_1.jpg: not a file Speaker Box Genius reads.");
  await expect(page.locator(".toast")).toHaveCount(0);
  // Closing the window clears it.
  await win.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: /Open \/ Import/ }).click();
  await expect(win.getByRole("alert")).toHaveCount(0);
});

test("A driver loaded over sized boxes: Boxes says they're still sized for the old one, until Size all or an edit (#777)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  const { readFileSync } = await import("node:fs");
  const file = (name: string) => ({ name, mimeType: "application/octet-stream", buffer: readFileSync(new URL(`../../engine/test/fixtures/${name}`, import.meta.url)) });
  const load = async (name: string) => {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /Open \/ Import/ }).click();
    await page.locator("dialog.open-window").locator("input[type=file]").setInputFiles(file(name));
    await expect(page.getByRole("status").filter({ hasText: "Size boxes for it" })).toBeVisible();
    await page.getByRole("tab", { name: /Boxes/ }).first().click();
  };
  await start(page);
  const line = page.locator("#panel-boxes .bx-stale");
  await load("um15-22.wdr");
  await expect(line).toContainText("Boxes are still sized for Example Audio EX10-4");
  // Size all on the line sizes them, and the line goes.
  await line.getByRole("button", { name: "Size all" }).click();
  await expect(line).toHaveCount(0);
  // Another driver over those boxes: the line names the one they were sized for.
  await load("sp-250p.wdr");
  await expect(line).toContainText("Boxes are still sized for");
  await expect(line).not.toContainText("EX10-4");
  // A hand edit of a box clears it too.
  const vb = page.locator('#panel-boxes .bx-card[data-kind="sealed"]').first().getByLabel("Vb").first();
  await vb.fill("33");
  await vb.press("Enter");
  await expect(line).toHaveCount(0);
});
