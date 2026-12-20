import { expect, test } from "@playwright/test";
import { openSystem, settled, start, pickView } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

// #1255 accessibility fixes from the 7 Dec full app test.

test("T-006: Tab meets the header's buttons in the order they are drawn (New before Share)", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones hide New and Share in the header");
  await start(page);
  const order = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".top-actions button, .top-actions a")]
      .filter((b) => b.offsetParent !== null && !(b as HTMLButtonElement).disabled)
      .map((b) => ({ name: b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "", x: b.getBoundingClientRect().x })),
  );
  // DOM (Tab) order is left to right.
  const xs = order.map((b) => b.x);
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
  expect(order.findIndex((b) => b.name === "New project")).toBeGreaterThanOrEqual(0);
});

test("T-010: closing Getting started tips puts focus back, not on the page's body", async ({ page }) => {
  await start(page);
  const opener = page.getByRole("button", { name: "Getting started tips" });
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  await page.getByRole("button", { name: "Got it" }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
  await expect(opener).toBeFocused();
});

test("T-055: a chart's legend is not a live region; each chart has its own short polite line", async ({ page }) => {
  await start(page);
  const chart = page.locator('figure[data-chart="response"]');
  await expect(chart.locator("svg[role=img]")).toBeVisible();
  await expect(chart.locator('[role="status"]')).toHaveCount(0);
  const live = chart.locator('p.sr-only[aria-live="polite"]');
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText("");
});

test("T-066: Used as: a role out of order is marked unavailable for screen readers, and its refusal offers no Undo", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the Driver tab's cards, desktop");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  await pickView(page, "Tweeter");
  await settled(page);
  await page.getByRole("tab", { name: /^\s*Driver/ }).locator("visible=true").first().click();
  await page.locator(".layout > .panel .dv-card").getByRole("button", { name: /^Used as/ }).click();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-13-used-as-${info.project.name}.png` });
  const sub = page.getByRole("menuitemradio", { name: /Subwoofer/ });
  await expect(sub).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("menuitemradio", { name: /^Tweeter/ })).not.toHaveAttribute("aria-disabled", "true");
  await sub.click({ force: true });
  const toast = page.locator(".toast");
  await expect(toast).toContainText("ways go from the lowest to the highest");
  await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("T-080, T-089: Settings' usage stats switch and a way's Level and Acoustic offset are named by their labels", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "desktop");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  await openSystem(page, "Ways");
  // Level and Acoustic offset sit in the way's Alignment fold (#1345 item 7).
  await page.locator("#panel-system .xo-way").first().locator("summary", { hasText: "Alignment" }).click();
  await expect(page.getByRole("textbox", { name: /^Acoustic offset/ }).first()).toBeAttached();
  await expect(page.getByLabel(/^Level/).first()).toBeAttached();
  await openSystem(page, "Settings");
  await expect(page.getByRole("switch", { name: "Help improve the app" })).toBeAttached();
});

test("T-050: an open baffle's Width, Height, From left, From bottom and Thickness are named by their labels", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the Boxes tab, desktop");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const ob = { ...newDesign("ob", []), id: "ob1", name: "Open baffle" };
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, designs: [ob] }));
  for (const name of ["Width", "Height", "From left", "From bottom", "Thickness"]) await expect(page.getByRole("textbox", { name, exact: true }).first()).toBeAttached();
});

/** Two ways: the woofer and a tweeter; the tweeter's Driver card. */
async function tweeterCard(page: import("@playwright/test").Page) {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  await pickView(page, "Tweeter");
  await settled(page);
  const tabs = page.locator(".phone-tabs");
  if (await tabs.isVisible()) await tabs.getByRole("tab", { name: /Driver/ }).click();
  else await page.getByRole("tab", { name: /^\s*Driver/ }).locator("visible=true").first().click();
  return page.locator("section.dv-card:visible").first();
}

test("Used as on a phone: a role out of order answers a tap with why; the window closes", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the phone window");
  const card = await tweeterCard(page);
  await card.getByRole("button", { name: /^Used as/ }).click();
  const win = page.locator('dialog[aria-label="Used as"]');
  await expect(win).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-7-${info.project.name}.png` });
  const sub = win.getByRole("menuitemradio", { name: /Subwoofer/ });
  await expect(sub).toHaveAttribute("aria-disabled", "true");
  await sub.click({ force: true });
  await expect(page.locator(".toast")).toContainText("ways go from the lowest to the highest");
  await expect(page.locator("dialog.ui-select-window")).toHaveCount(0);
});

test("Used as: every choice's name has the same weight", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the list, desktop");
  const card = await tweeterCard(page);
  await card.getByRole("button", { name: /^Used as/ }).click();
  const rows = page.getByRole("menu", { name: "Used as" }).getByRole("menuitemradio");
  const n = await rows.count();
  expect(n).toBeGreaterThan(1);
  await expect(rows.locator(".ui-menu-item-label")).toHaveCount(n);
  const weights = await rows.locator(".ui-menu-item-label").evaluateAll((els) => els.map((e) => getComputedStyle(e).fontWeight));
  expect(new Set(weights).size).toBe(1);
})

test("#1216: footer link groups are level-2 headings, the summary's box column is named, Open a file is a button", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  await page.goto("/app/");
  const dialog = page.getByRole("dialog", { name: "Start a new project" });
  await expect(dialog.getByRole("button", { name: /Open a file/ })).toBeVisible();
  await expect(dialog.locator("label[role=button]")).toHaveCount(0);
  await start(page);
  await expect(page.locator("footer.site-footer").getByRole("heading", { level: 2, name: "Learn" })).toBeVisible();
  await expect(page.locator(".summary-scroll thead th").first()).toHaveText("Box");
});

test("#1624: on a phone every screen has one main landmark, and the picked tab points at what it shows", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the bottom bar, phones");
  await start(page, `/app/${TWO_WAY}`);
  const tabs = page.locator(".phone-tabs");
  const check = async (screen: string) => {
    await expect(page.getByRole("main"), `${screen}: one main landmark`).toHaveCount(1);
    // An <aside> may not take the role main.
    await expect(page.locator("aside[role=main]"), `${screen}: an aside as main`).toHaveCount(0);
    const missing = await tabs.locator('[role="tab"][aria-selected="true"]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-controls")).filter((id) => id !== null && !document.getElementById(id)));
    expect(missing, `${screen}: aria-controls without its element`).toEqual([]);
  };
  for (const [view, names] of [
    ["System", ["Ways", "Parts", "Charts"]],
    ["Build", ["Cabinet", "Cut list", "Views"]],
    ["Tweeter", ["Driver", "Charts"]],
    ["Woofer", ["Boxes"]],
  ] as const) {
    await pickView(page, view);
    await settled(page);
    for (const name of names) {
      const tab = tabs.getByRole("tab", { name: new RegExp(name) });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await check(`${view} › ${name}`);
    }
  }
});
