import type { Locator, Page } from "@playwright/test";

/** Open the app (the start dialog closed), fonts loaded. */
export async function start(page: Page, url = "/app/") {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
}

/** After a Speaker bar tap: the screens follow on a deferred render (#739), so wait until they have. */
export async function settled(page: Page) {
  await page.locator(".layout[data-switching]").waitFor({ state: "detached" });
}

/** System on the Speaker bar, then one of its tabs (on a phone, the bottom bar's; Settings there is the view switcher's last row). */
export async function openSystem(page: Page, tab: "Ways" | "Parts" | "Settings" = "Ways") {
  if (tab === "Settings" && phoneBar(page)) {
    await waySwitch(page).click();
    await page.locator(".way-switch").getByRole("menuitemradio", { name: "Settings", exact: true }).click();
    await settled(page);
    return;
  }
  await pickView(page, "System");
  await settled(page);
  await page.getByRole("tab", { name: new RegExp(`^\\s*${tab}\\s*$`) }).locator("visible=true").first().click();
}

/** Build on the Speaker bar, with its Cabinet panel showing (on a phone, the bottom bar's Cabinet). */
export async function openBuild(page: Page) {
  await pickView(page, "Build");
  await settled(page);
  const cabinet = page.locator(".phone-tabs").getByRole("tab", { name: /Cabinet/ });
  if (await cabinet.isVisible()) await cabinet.click();
}

/**
 * Build › Views: show the front or the side section. A wide card shows both side by side (2D | 3D,
 * #996); a narrower one shows one at a time (Front | Side | 3D).
 */
export async function buildView(page: Page, view: "Front" | "Side" | "3D") {
  const views = page.locator(".build-views .ui-card");
  const radio = views.getByRole("radio", { name: view, exact: true });
  if (await radio.count()) return radio.first().click();
  await views.getByRole("radio", { name: view === "3D" ? "3D" : "2D", exact: true }).first().click();
}

/** A dropdown of choices (MenuSelect, #1345 item 51): open the field named `label` in `scope` and pick the option whose name starts with `option`. */
export async function choose(scope: Locator, label: string, option: string) {
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await scope.getByRole("button", { name: new RegExp(`^${esc(label)}: `) }).first().click();
  await scope.page().getByRole("menuitemradio", { name: new RegExp(`^${esc(option)}`) }).click();
}

/** System's charts on a phone are tabs under the first chart (#1345 item 21): show this one. Wide screens show them all. */
export async function systemChart(page: Page, name: string) {
  const tabs = page.locator(".system-phone-bar .chart-tabs");
  if (await tabs.isVisible()) await tabs.getByRole("tab", { name, exact: true }).click();
}

/** Under 768 px the Speaker bar is the view switcher, the bottom bar's first slot (#1456). */
export const phoneBar = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768;

const startsWith = (name: string | RegExp) => (typeof name === "string" ? new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) : name);

/** The view switcher's button (under 768 px). */
export const waySwitch = (page: Page) => page.locator("nav.phone-nav .way-switch > .ui-button");

/**
 * Open a way (by name, or its place counting from 0), System or Build: the Speaker bar's tab, or on
 * a phone the way switcher's row whose name starts with `name`.
 */
export async function pickView(page: Page, name: string | RegExp | number) {
  if (phoneBar(page)) {
    await waySwitch(page).click();
    const menu = page.locator(".way-switch");
    await (typeof name === "number" ? menu.getByRole("menuitemradio").nth(name) : menu.getByRole("menuitemradio", { name: startsWith(name) }).first()).click();
    return;
  }
  const tabs = page.locator("nav.speaker-bar").getByRole("tab");
  await (typeof name === "number" ? tabs.nth(name) : page.locator("nav.speaker-bar").getByRole("tab", { name }).first()).click();
}

/** Add a way…: the Speaker bar's button, or on a phone the way switcher's row. */
export async function openAddWaySheet(page: Page) {
  if (phoneBar(page)) {
    await waySwitch(page).click();
    await page.locator(".way-switch").getByRole("menuitem", { name: "Add a way…" }).click();
    return;
  }
  await page.locator("nav.speaker-bar").getByRole("button", { name: "Add a way…" }).click();
}

/** How many ways (or System / Build) are named so: the Speaker bar's tabs, or the way switcher's rows (its menu opened and closed again). */
export async function viewCount(page: Page, name: string | RegExp): Promise<number> {
  if (!phoneBar(page)) return page.locator("nav.speaker-bar").getByRole("tab", { name }).count();
  const list = page.locator(".way-switch .ui-menu-list");
  if (!(await list.isVisible())) await waySwitch(page).click();
  await list.waitFor();
  const n = await list.getByRole("menuitemradio", { name: startsWith(name) }).count();
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  return n;
}

/** The open view: a Speaker bar tab that is selected, or on a phone the switcher named "View: …". */
export function openView(page: Page, name: string): Locator {
  return phoneBar(page) ? page.locator("nav.phone-nav").getByRole("button", { name: `View: ${name}`, exact: true }) : page.locator("nav.speaker-bar").getByRole("tab", { name, selected: true });
}

/** The demo project at its rated 250 W: every box over Xmax, the ported box's port too fast, the cone free below 20 Hz. */
export async function hotDemo(page: Page) {
  const size = page.viewportSize()!;
  // The drive's quick buttons are on the desktop layout: set it there, then back to this size.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByText("Explore the live demo project").click();
  await page.locator('figure[data-chart="response"] svg[role=img]').waitFor();
  await page.getByRole("button", { name: /Rated 250 W/ }).click();
  await page.setViewportSize(size);
}
