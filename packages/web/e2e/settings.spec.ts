import { expect, test, type Page } from "@playwright/test";
import { openSystem, start, choose } from "./nav.ts";

/** Open the app on System → Settings (the start dialog closed), fonts loaded. */
async function settings(page: Page) {
  await start(page);
  await openSystem(page, "Settings");
  await page.locator("#panel-settings .ui-section").first().waitFor();
}

const row = (page: Page, title: string) => page.locator("#panel-settings .ui-section").filter({ has: page.locator(".ui-section-title", { hasText: new RegExp(`^${title}$`) }) }).first();
const value = (page: Page, title: string) => row(page, title).locator(".ui-section-value");

test("Settings: General, Simulation, Limits and Privacy cards, each setting a row that shows its value", async ({ page }) => {
  await settings(page);
  await expect(page.locator("#panel-settings .ui-card-title")).toHaveText(["General", "Simulation", "Limits", "Privacy"]);
  await expect(value(page, "Match")).toHaveText("Default");
  await expect(value(page, "Box")).toHaveText("Ql 10 · Qa 100 · Qp 100");
  await expect(value(page, "Amplifier")).toHaveText("No limit");
});

test("Settings: Match sets the conventions; a hand change reads Custom", async ({ page }) => {
  await settings(page);
  await row(page, "Match").locator(":scope > summary").click();
  await choose(row(page, "Match"), "Match", "WinISD");
  await expect(value(page, "Match")).toHaveText("WinISD");
  await expect(value(page, "Voice coil")).toHaveText("Le off · Cold");
  await row(page, "Ports").locator(":scope > summary").click();
  await choose(row(page, "Ports"), "Ports", "Pipe");
  await expect(value(page, "Match")).toHaveText("Custom");
  await expect(row(page, "Match").locator(".hint").first()).toContainText("WinISD except");
});

test("Settings: My conditions shows its fields; the amp's ratings fill the limits", async ({ page }) => {
  await settings(page);
  await row(page, "Air").locator(":scope > summary").click();
  await choose(row(page, "Air"), "Air", "My conditions");
  await expect(row(page, "Air").getByRole("textbox", { name: "Temperature" })).toBeVisible();
  await expect(value(page, "Air")).toHaveText("20 °C · 50 % · 1013 hPa");
  const amp = row(page, "Amplifier");
  await amp.locator(":scope > summary").click();
  await amp.locator(".ui-disclosure summary").click();
  await amp.getByRole("textbox", { name: "Rated" }).fill("350");
  await amp.getByRole("textbox", { name: "Rated" }).blur();
  await amp.getByRole("textbox", { name: "and", exact: true }).fill("550");
  await amp.getByRole("textbox", { name: "and", exact: true }).blur();
  await amp.getByRole("button", { name: /^Use / }).click();
  await expect(value(page, "Amplifier")).toHaveText(/^\d+(\.\d+)? V · \d+(\.\d+)? A$/);
});

test("Settings: Help improve the app is on by default, and switching it off is kept in this browser", async ({ page }) => {
  await settings(page);
  const sw = page.getByRole("switch", { name: "Help improve the app" });
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  expect(await page.evaluate(() => localStorage.getItem("sbg.usageStats"))).toBe("off");
  await page.reload();
  await settings(page);
  await expect(page.getByRole("switch", { name: "Help improve the app" })).toHaveAttribute("aria-checked", "false");
});

test("Settings: the General and Simulation cards", async ({ page }) => {
  await settings(page);
  await page.mouse.move(0, 0);
  await expect(page.locator("#panel-settings .ui-card").nth(1)).toHaveScreenshot("settings-simulation-card.png");
});

test("Settings on phones: controls look at least 34 px and take taps across 44 px; no sideways scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await settings(page);
  for (const t of ["Match", "Amplifier & cable", "Air", "Voice coil", "Box", "Ports", "SPL", "Amplifier", "Port speed & excursion", "Air distortion"]) await row(page, t).locator(":scope > summary").click();
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const panel = document.querySelector("#panel-settings")!;
    const name = (el: Element) => `${el.className} "${el.textContent?.trim().slice(0, 20)}"`;
    for (const el of panel.querySelectorAll(".ui-button:not([data-size=sm]), .ui-number")) {
      const h = el.getBoundingClientRect().height;
      if (el.checkVisibility() && h > 0 && h < 34) out.push(`${name(el)} looks ${h} px`);
    }
    for (const el of panel.querySelectorAll(".ui-button, .ui-number input, .ui-switch")) {
      if (!el.checkVisibility()) continue;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(x, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !el.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && el.contains(document.elementFromPoint(x, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!el.contains(hit) && !shared)) out.push(`${name(el)}: a tap ${dy} px from the middle misses (${hit?.className})`);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("Settings: General ⋯ › Reset settings asks, then puts every setting and remembered view back; projects stay", async ({ page }, info) => {
  await settings(page);
  await page.locator("#panel-settings").getByRole("radio", { name: "Imperial" }).click();
  await page.evaluate(() => {
    localStorage.setItem("sbg.chartsPerRow", "1");
    localStorage.setItem("sbg.fold.way.crossover", "1");
    localStorage.setItem("sbg.usageStats", "off");
    localStorage.setItem("speaker-box-genius.projects", "[]");
  });
  const general = page.locator("#panel-settings .ui-card").first();
  await general.getByRole("button", { name: "More for General" }).click();
  if (process.env.SHOTS_RESET) await page.screenshot({ path: `shots/reset-menu-${info.project.name}.png` });
  await page.getByRole("menuitem", { name: "Reset settings" }).click();
  const sheet = page.getByRole("dialog", { name: "Reset settings?" });
  await expect(sheet).toContainText("Projects and drafts are kept.");
  if (process.env.SHOTS_RESET) await page.screenshot({ path: `shots/reset-window-${info.project.name}.png` });
  // Cancel keeps everything.
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("sbg.chartsPerRow"))).toBe("1");
  await general.getByRole("button", { name: "More for General" }).click();
  await page.getByRole("menuitem", { name: "Reset settings" }).click();
  await Promise.all([page.waitForEvent("load"), sheet.getByRole("button", { name: "Reset", exact: true }).click()]);
  const kept = await page.evaluate(() => ["sbg.chartsPerRow", "sbg.fold.way.crossover", "sbg.usageStats", "speaker-box-genius.projects"].map((k) => localStorage.getItem(k)));
  expect(kept).toEqual([null, null, null, "[]"]);
  await page.keyboard.press("Escape");
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings").getByRole("radio", { name: "Metric" })).toBeChecked();
});
