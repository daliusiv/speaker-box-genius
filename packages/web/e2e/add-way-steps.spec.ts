import { expect, test, type Page } from "@playwright/test";
import { openAddWaySheet, start } from "./nav.ts";

/** #1396: Add a way and Start with a driver in two steps: what it does, then the driver and its box. */

/** A real tweeter, midrange and mid-bass as the whole database: CI's UI job builds the app without `pnpm build:db`. */
async function serveDrivers(page: Page) {
  const { readFileSync } = await import("node:fs");
  const ids = ["sb-acoustics/sb26adc-c000-4", "sb-acoustics/mr13p-8", "sb-acoustics/mt19cp-8"];
  const recs = Object.fromEntries(ids.map((id) => {
    const { traced: _t, files: _f, ...rec } = JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"));
    return [id, rec];
  }));
  const drivers = ids.map((id) => {
    const rec = recs[id];
    return { id, brand: rec.brand, model: rec.model, type: rec.type, ohms: rec.nominal_ohms, size_in: rec.size_in, fs: rec.ts.fs, sd_cm2: rec.ts.sd_cm2 };
  });
  const index = { generated: "test", brands: {}, drivers, filesOnly: [], passiveRadiators: [] };
  await page.context().route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.context().route("**/db/sb-acoustics.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ drivers: recs, passiveRadiators: {} }) }));
}

async function openAddWay(page: Page) {
  await serveDrivers(page);
  await start(page);
  await openAddWaySheet(page);
  // Its name changes between the steps ("Add a way", then "Add a tweeter").
  const sheet = page.locator("dialog.add-way");
  await sheet.waitFor();
  return sheet;
}

/** Next, then wait until step 2's driver field is ready (the database has loaded). */
async function next(page: Page) {
  const sheet = page.locator("dialog.add-way");
  await sheet.getByRole("button", { name: "Next" }).click();
  await expect(sheet.getByRole("button", { name: /^Choose a / })).toBeEnabled();
}

const named = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

test("Add a way opens on step 1: the types, Cancel and Next", async ({ page }) => {
  const sheet = await openAddWay(page);
  await expect(named(page, "Add a way")).toBeVisible();
  await expect(sheet.getByRole("group", { name: "What it does" })).toBeVisible();
  await expect(sheet.getByText("stays as it is.")).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Box for this way" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /^Choose a / })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Next" })).toBeEnabled();
  await expect(sheet.getByText("Each way has its own driver, boxes and charts. You can change all of it later.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Add / })).toHaveCount(0);
});

test("Next shows step 2 titled for the way, with Back and a disabled Add", async ({ page }) => {
  const sheet = await openAddWay(page);
  const roles = sheet.getByRole("group", { name: "What it does" });
  await roles.getByRole("radio", { name: /^Tweeter/ }).check();
  await next(page);
  await expect(named(page, "Add a tweeter")).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Choose a tweeter/ })).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Box for this way" })).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "Drivers in this way" })).toBeVisible();
  await expect(roles).toBeHidden();
  await expect(sheet.getByRole("button", { name: "Back" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Add tweeter" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await expect(sheet.getByText("Each way has its own driver, boxes and charts.")).toHaveCount(0);

  await sheet.getByRole("button", { name: "Back" }).click();
  await roles.getByRole("radio", { name: /Midrange/ }).check();
  await next(page);
  await expect(named(page, "Add a midrange")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Add midrange" })).toBeVisible();
});

test("Back keeps the choices; another type resets driver and box", async ({ page }) => {
  const sheet = await openAddWay(page);
  const roles = sheet.getByRole("group", { name: "What it does" });
  const boxes = sheet.getByRole("group", { name: "Box for this way" });
  const count = sheet.getByRole("textbox", { name: "Drivers in this way" });
  await roles.getByRole("radio", { name: /Midrange/ }).check();
  await next(page);
  await boxes.getByRole("radio", { name: /No box/ }).check();
  await sheet.getByRole("button", { name: "More: Drivers in this way" }).click();
  await expect(count).toHaveValue("2");
  await sheet.getByRole("button", { name: "Back" }).click();
  await expect(roles.getByRole("radio", { name: /Midrange/ })).toBeChecked();
  await next(page);
  await expect(boxes.getByRole("radio", { name: /No box/ })).toBeChecked();
  await expect(count).toHaveValue("2");

  await sheet.getByRole("button", { name: "Back" }).click();
  await roles.getByRole("radio", { name: /Mid-bass/ }).check();
  await next(page);
  await expect(boxes.getByRole("radio", { name: /In the cabinet/ })).toBeChecked();
  await expect(count).toHaveValue("2");
});

test("Closing and reopening starts at step 1", async ({ page }, info) => {
  // On a phone the sheet fills the screen: nothing outside it to click.
  const ways = info.project.name === "phone" ? (["Escape", "✕"] as const) : (["Escape", "✕", "outside"] as const);
  for (const close of ways) {
    const sheet = await openAddWay(page);
    await next(page);
    if (close === "Escape") await page.keyboard.press("Escape");
    else if (close === "✕") await sheet.getByRole("button", { name: "Close" }).click();
    // A click outside the sheet (the window's corner) lands on the dialog's backdrop, which closes it.
    else {
      const size = page.viewportSize()!;
      const box = (await sheet.boundingBox())!;
      expect(box.x + box.width < size.width - 8 || box.y + box.height < size.height - 8, "room outside the sheet").toBe(true);
      await page.mouse.click(size.width - 4, size.height - 4);
    }
    await expect(sheet).toBeHidden();
    await openAddWaySheet(page);
    await expect(named(page, "Add a way")).toBeVisible();
    await expect(sheet.getByRole("group", { name: "What it does" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  }
});

test("A screen reader hears the new step's title on Next and Back (#1435)", async ({ page }) => {
  const sheet = await openAddWay(page);
  // The title is a polite live region: its new text is read out when the step changes.
  const title = sheet.locator(".ui-sheet-head h2");
  await expect(title).toHaveAttribute("aria-live", "polite");
  await expect(title).toHaveText("Add a way");
  await sheet.getByRole("group", { name: "What it does" }).getByRole("radio", { name: /^Tweeter/ }).check();
  await next(page);
  await expect(title).toHaveText("Add a tweeter");
  await sheet.getByRole("button", { name: "Back" }).click();
  await expect(title).toHaveText("Add a way");
  // Other windows don't announce their titles.
  await page.keyboard.press("Escape");
  await page.locator("header").getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: /^Share/ }).click();
  await expect(page.locator("dialog[open] .ui-sheet-head h2").last()).not.toHaveAttribute("aria-live");
});

test("Keyboard focus follows the step", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "keyboard: desktop only");
  const sheet = await openAddWay(page);
  const tweeter = sheet.getByRole("group", { name: "What it does" }).getByRole("radio", { name: /^Tweeter/ });
  await tweeter.check();
  await next(page);
  await sheet.getByRole("button", { name: "Back" }).click();
  await expect(tweeter).toBeFocused();
  await next(page);
  await expect(sheet.getByRole("button", { name: /^Choose a tweeter/ })).toBeFocused();
});

test("A double tap on Next doesn't add the way", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the footer is pinned and right-aligned on a phone");
  const sheet = await openAddWay(page);
  await sheet.getByRole("group", { name: "What it does" }).getByRole("radio", { name: /^Tweeter/ }).check();
  await next(page);
  await sheet.getByRole("button", { name: /^Choose a tweeter/ }).click();
  const picker = page.locator("dialog[open]").last();
  await picker.locator("tbody tr").first().waitFor();
  // Past the list's tap guard (a tap as the rows appear doesn't pick).
  await page.waitForTimeout(500);
  await picker.locator("tbody tr").first().click();
  await expect(sheet.getByRole("button", { name: "Add tweeter" })).toBeEnabled();
  await sheet.getByRole("button", { name: "Back" }).click();
  await page.waitForTimeout(450);
  await sheet.getByRole("button", { name: "Next" }).dblclick();
  await page.waitForTimeout(300);
  await expect(named(page, "Add a tweeter")).toBeVisible();
  await expect(page.locator(".toast").filter({ hasText: /^Added the tweeter/ })).toHaveCount(0);
  // No add was started either: one in flight would disable Add (#1435), whatever the driver's load time.
  await expect(sheet.getByRole("button", { name: "Add tweeter" })).toBeEnabled();
});

test("Both steps fit a phone without scrolling", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  const sheet = await openAddWay(page);
  const fits = () => sheet.locator(".ui-sheet-body").evaluate((b) => b.scrollHeight <= b.clientHeight);
  expect(await fits()).toBe(true);
  await next(page);
  expect(await fits()).toBe(true);
});

test("Start with a driver has the same two steps", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: /^Start with a driver/ }).click();
  const sheet = named(page, "Start with a driver");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("group", { name: "What it does" })).toBeVisible();
  await expect(sheet.getByText("Add more ways later with Add a way. You can change all of it.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeVisible();
  await sheet.getByRole("button", { name: "Next" }).click();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Type the T/S instead" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Back" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await expect(sheet.getByRole("group", { name: "Boxes" })).toBeVisible();
  await sheet.getByRole("button", { name: "Type the T/S instead" }).click();
  await expect(sheet).toBeHidden();
});

test("Start with a driver: the driver button names the job as step 1 does (#1256 T-019)", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: /^Start with a driver/ }).click();
  const sheet = named(page, "Start with a driver");
  for (const [role, button] of [["Woofer", "Choose a woofer"], ["Midrange", "Choose a midrange"]] as const) {
    await sheet.getByRole("radio", { name: new RegExp(`^${role}`) }).check();
    await sheet.getByRole("button", { name: "Next" }).click();
    await expect(sheet.getByRole("button", { name: new RegExp(`^${button}`) })).toBeVisible();
    await sheet.getByRole("button", { name: "Back" }).click();
  }
});

test("The Mid-bass list's line reads Mid-bass in Start with a driver; Add a way keeps its wording (#1256 T-019)", async ({ page }) => {
  const line = async (sheet: ReturnType<typeof named>) => {
    await sheet.getByRole("radio", { name: /^Mid-bass/ }).check();
    await next(page);
    return sheet.locator(".add-way-driver .hint");
  };
  await serveDrivers(page);
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: /^Start with a driver/ }).click();
  await expect(await line(named(page, "Start with a driver"))).toContainText("Mid-bass and woofer drivers");
  await expect(await line(await openAddWay(page))).toContainText("Midbass and woofer drivers");
});

test("Start with a driver: Back keeps the choices, and it reopens on step 1 (#1435)", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  const startDialog = page.getByRole("dialog", { name: "Start a new project" });
  await startDialog.getByRole("button", { name: /^Start with a driver/ }).click();
  const sheet = named(page, "Start with a driver");
  const roles = sheet.getByRole("group", { name: "What it does" });
  await roles.getByRole("radio", { name: /^Midrange/ }).check();
  await sheet.getByRole("button", { name: "Next" }).click();
  const boxes = sheet.getByRole("group", { name: "Boxes" });
  await boxes.getByRole("radio", { name: /No box/ }).check();
  await sheet.getByRole("button", { name: "Back" }).click();
  await expect(roles.getByRole("radio", { name: /^Midrange/ })).toBeChecked();
  await sheet.getByRole("button", { name: "Next" }).click();
  await expect(boxes.getByRole("radio", { name: /No box/ })).toBeChecked();
  // Closed on step 2 and opened again: step 1.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  if (!(await startDialog.isVisible())) {
    await page.goto("/app/");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/app/");
  }
  await startDialog.getByRole("button", { name: /^Start with a driver/ }).click();
  await expect(roles).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Next" })).toBeVisible();
  await expect(boxes).toHaveCount(0);
});

test("Start with a driver: Not sure's list is titled Drivers (#1705)", async ({ page }) => {
  const index = { generated: "2026-01-01T00:00:00.000Z", brands: { t: { name: "Test" } }, drivers: [{ id: "t/w1", brand: "Test", model: "W1", type: "woofer", ohms: 8, size_in: 8, fs: 35, qts: 0.4, xmax_mm: 6, sd_cm2: 210, status: "community", source: "datasheet" }], passiveRadiators: [] };
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: /^Start with a driver/ }).click();
  const sheet = named(page, "Start with a driver");
  for (const [role, title] of [["Not sure", "Drivers"], ["Woofer", "Woofer drivers"]] as const) {
    await sheet.getByRole("radio", { name: new RegExp(`^${role}`) }).check();
    await sheet.getByRole("button", { name: "Next" }).click();
    await sheet.getByRole("button", { name: /^Choose a/ }).click();
    const list = page.getByRole("dialog", { name: title, exact: true });
    await expect(list.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await list.getByRole("button", { name: "Close" }).click();
    await sheet.getByRole("button", { name: "Back" }).click();
  }
});
