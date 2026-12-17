import { expect, test, type Page } from "@playwright/test";

/** A first visit with nothing kept: the demo, after closing the launcher. */
async function demo(page: Page) {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: "Close" }).click();
}

/** One change to the project: a second driver. */
async function edit(page: Page, isMobile: boolean) {
  await page.locator(isMobile ? "nav.phone-nav" : ".desktop-tabs").getByRole("tab", { name: "Driver" }).click();
  await page.getByRole("button", { name: "More: Number of drivers" }).locator("visible=true").first().click();
}

test("Resume: the plain address opens the last project kept here, with a way to start a new one", async ({ page, context, isMobile }, info) => {
  // What is kept and reopened doesn't depend on the screen; "+ New" below still runs on a phone.
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await demo(page);
  // The untouched example isn't kept.
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => localStorage.getItem("sbg.drafts"))).toBeNull();
  await edit(page, isMobile);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sbg.drafts") ?? "[]").length)).toBe(1);

  const next = await context.newPage();
  await next.goto("/app/");
  await expect(next.getByRole("dialog", { name: "Start a new project" })).toBeHidden();
  const toast = next.getByRole("status").filter({ hasText: "Opened your last project" });
  await expect(toast).toContainText("EX10-4 · 3 boxes");
  await expect(toast.getByRole("button", { name: "New project" })).toBeVisible();
  // Its address is the project's link, so a reload keeps it.
  await expect.poll(() => next.evaluate(() => location.hash)).toMatch(/^#[sz]=/);
});

test("Resume: Open / Import lists autosaved projects, and Keep… names one", async ({ page, isMobile }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await demo(page);
  await edit(page, isMobile);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sbg.drafts") ?? "[]").length)).toBe(1);
  await page.keyboard.press("Control+o");
  const sheet = page.getByRole("dialog", { name: "Open / Import" });
  const row = sheet.locator(".saved-list li").first();
  await expect(row).toContainText("autosaved");
  await row.getByRole("button", { name: "Keep…" }).click();
  await sheet.getByRole("textbox", { name: "Name" }).fill("My first sub");
  await sheet.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(sheet.locator(".saved-list li").first()).toContainText("My first sub");
  await expect(sheet.locator(".saved-list li").first()).toContainText("saved ·");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("sbg.drafts") ?? "[]").length)).toBe(0);
});

test("Resume: a share link still opens the link, not the last project", async ({ page, context, isMobile }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await demo(page);
  await edit(page, isMobile);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sbg.drafts") ?? "[]").length)).toBe(1);
  const link = await page.evaluate(() => location.hash);
  const next = await context.newPage();
  await next.goto("/app/" + link);
  await expect(next.getByRole("status").filter({ hasText: "Opened your last project" })).toHaveCount(0);
});

/** New project: the header's + on wide screens, the Menu on phones (M1). */
async function newProject(page: Page, isMobile: boolean) {
  if (!isMobile) return page.getByRole("button", { name: "New project" }).first().click();
  await page.locator("header").getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: /New project/ }).click();
}

test("+ New: the launcher opens in this tab, the project in use waits in Recent", async ({ page, context, isMobile }) => {
  await demo(page);
  await edit(page, isMobile);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sbg.drafts") ?? "[]").length)).toBe(1);
  const pages = context.pages().length;
  await newProject(page, isMobile);
  const launcher = page.getByRole("dialog", { name: "Start a new project" });
  await expect(launcher).toBeVisible();
  expect(context.pages().length).toBe(pages);
  const recent = launcher.getByRole("group", { name: "Recent projects" });
  await expect(recent.getByRole("button", { name: /EX10-4 · 3 boxes/ })).toBeVisible();
  await expect(recent.getByRole("button", { name: "Open a file…" })).toBeVisible();
  // A tile starts afresh; the edited project stays in Recent.
  await launcher.getByText("Explore the live demo project").click();
  await expect(page.getByRole("status").filter({ hasText: "is in Recent if you need it" })).toBeVisible();
  await newProject(page, isMobile);
  await launcher.getByRole("group", { name: "Recent projects" }).getByRole("button", { name: /EX10-4 · 3 boxes/ }).click();
  await expect(launcher).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Opened “EX10-4 · 3 boxes”" })).toBeVisible();
});

test("Resume: a damaged link opened in a new tab opens the last project, and says the link couldn't be opened (#1301 item 4)", async ({ page, context, isMobile }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await demo(page);
  await edit(page, isMobile);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sbg.drafts") ?? "[]").length)).toBe(1);
  const next = await context.newPage();
  await next.goto("/app/#z=damaged0000");
  await expect(next.getByRole("status")).toContainText("This link couldn't be opened.");
  // The last project (two drivers), not a new default one; its own link replaces the damaged one.
  await next.locator(".desktop-tabs").getByRole("tab", { name: "Driver" }).click();
  await expect(next.getByRole("textbox", { name: "Number of drivers" }).locator("visible=true").first()).toHaveValue("2");
  // The link is written a moment after load (debounced, async), so wait for it to replace the damaged one.
  await expect.poll(() => next.evaluate(() => location.hash)).not.toBe("#z=damaged0000");
  expect(await next.evaluate(() => location.hash)).toMatch(/^#[sz]=/);
});

test("Autosave: a draft the browser won't keep (storage full) says so once per visit (#1319)", async ({ page, isMobile }) => {
  await demo(page);
  // From here on the browser refuses the drafts' key, as a full store does.
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === "sbg.drafts") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return set.call(this, k, v);
    };
  });
  const said = page.getByText("This browser won't let the page save. Save a project file (.sbgenius) instead.");
  await edit(page, isMobile);
  await expect(said).toBeVisible();
  await expect(said).toHaveCount(1);
  // Dismissed, it stays away while more edits fail.
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(said).toHaveCount(0);
  await page.getByRole("button", { name: "More: Number of drivers" }).locator("visible=true").first().click();
  await page.waitForTimeout(2000);
  await expect(said).toHaveCount(0);
});
