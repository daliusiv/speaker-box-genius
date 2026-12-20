import { expect, test, type Page } from "@playwright/test";
import { settled, pickView } from "./nav.ts";

/** System → Ways' Schematic chart (#1273): every way's network; a part clicked goes to its field on the way's card. */
const THREE_WAY = "#z=pZPNjpswFIVfJbprx7WNyUy8y2S66Gb6M4suqgoZcBJrADO2AxlFvHtlSICJqlZqd8b3-Pr4foczNCA4gtzqRtkHK6scBHw8ybIu1GJzzLUBBLVplQVBEaRytysUiDOYCoS3R9UhaExxLPvNVuf-kGQlCE7xCsFB6f3B9xsxQ5Cr-lpe4XsEuZal8srOTnhTfx-bsGHjcTwWUcy60MfpfeVA_DiDDoZzCghedG_eKVmoHBBUMpiC5-G7Q1ctm7SNqvxc-8VY_04bTdraznTSOd2ohZW5lt5YB91PBK5W8iUM6gytfJvZa4M9a8LgoDVmp-x0RRtNtVIHL9lBlqmyn6rh5KRkk9K3Kgyuv9b4g7LDbQPGp8vDHxabzByd15lbPD_QeLvZRmTJ4Rb3XDgWP1u918GCS5fyWv3gUhpnMru08S68dedARAzHCF5LB4LjFUXwqhwIgiOO4NUPS4qgkS4pQDCCGQKrQESYInB5kpUMxD1DUJYu2YOgFEcI0qJv1yEoVFIeQhfKEJxKeUrKkCkEtUpaEDH5t1AgaNJgKMYcQW2VUx4EfPXZguA7cteP93fpputgb5ZuxsNDpnwziu9u8j2ceZfv8Jh3-aY8jHEA8KhdHbwRzKIuhOBPcNn62-Nmu9wS8t-A2drmMltm11YT5BUhF8Ys8LsgXo-EV3wkTDBhhPML5AnxOvzjF8YE83hgzDCfMybxjDHBbMRMyd8463Ri_GQWqTndMLydLaFdEBTaeVXpat9rtPOyylQSQCI49WiqY1EgeBvXXdf9Ag";

/** The 3-way on System with the LR4 starting point's parts, on the Ways panel. */
async function threeWay(page: Page) {
  await page.goto("/app/" + THREE_WAY);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await pickView(page, "System");
  await settled(page);
  const ways = page.locator(".phone-tabs").getByRole("tab", { name: /Ways/ });
  if (await ways.isVisible()) await ways.click();
  await page.getByRole("button", { name: "Apply starting point" }).click();
  await settled(page);
}

const schematic = (page: Page) => page.locator('[data-chart="system-schematic"]');

async function toCharts(page: Page) {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await tab.isVisible()) await tab.click();
}

test("the Schematic chart is first, every way lowest first; a part clicked selects its field on the way's card", async ({ page, isMobile }) => {
  await threeWay(page);
  await toCharts(page);
  await expect(schematic(page)).toBeVisible();
  // First slot: the lowest order of the shown cells.
  const first = await page.locator(".system-charts .system-cell:not([hidden])").evaluateAll((els) => els.sort((a, b) => Number(getComputedStyle(a).order) - Number(getComputedStyle(b).order))[0]?.querySelector("[data-chart]")?.getAttribute("data-chart"));
  expect(first).toBe("system-schematic");
  await expect(schematic(page).locator(".xo-sch-way-name")).toHaveText([/Woofer$/, /Mid$/, /Tweeter$/]);
  // The mid's second part (L1, across): its inductance field, focused and selected, the row flashed.
  // Only the side panel scrolls: the page (and the charts) stay put, click after click.
  const pageY = await page.evaluate(() => scrollY);
  await schematic(page).getByRole("group", { name: "Mid network" }).getByRole("button").nth(1).click();
  const midCard = page.locator('#panel-system section.xo-way[aria-label="Mid"]');
  const field = midCard.getByRole("textbox", { name: "L1 inductance" });
  await expect(field).toBeFocused();
  expect(await field.evaluate((n: HTMLInputElement) => n.selectionEnd! - n.selectionStart!)).toBeGreaterThan(0);
  await expect(midCard.locator('.xo-part[data-part="1"]')).toHaveAttribute("data-flash", "");
  if (!isMobile) {
    await schematic(page).getByRole("group", { name: "Woofer network" }).getByRole("button").nth(0).click();
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => scrollY)).toBe(pageY);
  }
});

test("a part's field with focus is drawn in the accent colour on the schematic", async ({ page, isMobile }) => {
  test.skip(isMobile, "the way cards and the charts are separate views on a phone");
  await threeWay(page);
  await expect(schematic(page).locator(".xo-sch-part.active")).toHaveCount(0);
  await page.locator('#panel-system section.xo-way[aria-label="Woofer"]').getByRole("textbox", { name: "L1 inductance" }).focus();
  const woofer = schematic(page).getByRole("group", { name: "Woofer network" });
  await expect(woofer.locator(".xo-sch-part.active")).toHaveCount(1);
  await expect(woofer.locator(".xo-sch-part.active")).toHaveAttribute("aria-label", /^Woofer L1: /);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await expect(schematic(page).locator(".xo-sch-part.active")).toHaveCount(0);
});

test("Parts lists every way's parts under the way's name; no network card", async ({ page }) => {
  await threeWay(page);
  const parts = page.locator(".system-tabs, .phone-tabs").getByRole("tab", { name: "Parts" }).filter({ visible: true }).first();
  await parts.click();
  await settled(page);
  const panel = page.locator(".system-panel").filter({ has: page.locator(".ui-card-title", { hasText: "Parts list" }) });
  await expect(panel.locator(".ui-card-title", { hasText: /network$/ })).toHaveCount(0);
  // A fold per way, open by default (#1345 item 58).
  await expect(panel.locator("details.ui-section > summary .ui-section-title")).toHaveText(["Woofer", "Mid", "Tweeter"]);
  await expect(panel.getByRole("list", { name: "Tweeter parts" }).locator(".parts-row")).not.toHaveCount(0);
});

test("a part clicked while Parts is open opens the Ways tab at its field", async ({ page }) => {
  await threeWay(page);
  await page.locator(".system-tabs, .phone-tabs").getByRole("tab", { name: "Parts" }).filter({ visible: true }).first().click();
  await expect(page.locator(".system-panel .ui-card-title", { hasText: "Parts list" })).toBeVisible();
  await toCharts(page);
  await schematic(page).getByRole("group", { name: "Tweeter network" }).getByRole("button").nth(0).click();
  await expect(page.locator(".system-tabs, .phone-tabs").getByRole("tab", { name: "Ways" }).filter({ visible: true }).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('#panel-system section.xo-way[aria-label="Tweeter"]').getByRole("textbox", { name: "C1 capacitance" })).toBeFocused();
});

test("the drawings are compact by default; Full size shows the roomy drawing, which scrolls, and Fit to width goes back (#1500)", async ({ page, isMobile }) => {
  await threeWay(page);
  await toCharts(page);
  const rows = schematic(page).locator(".xo-sch-scroll");
  const widths = () => rows.evaluateAll((els) => els.map((e) => ({ svg: e.querySelector("svg")!.getBoundingClientRect().width, room: e.clientWidth })));
  const compact = await widths();
  // A 4-part way (the tweeter's LR4 high-pass) fits a phone with its driver: no sideways scroll.
  if (isMobile) expect(compact[2]!.svg).toBeLessThanOrEqual(compact[2]!.room);
  const fullSize = schematic(page).getByRole("button", { name: "Full size" });
  if (!compact.some((w) => w.svg > w.room) && !(await fullSize.isVisible())) return; // everything fits full size: no button
  await fullSize.click();
  const full = await widths();
  for (const [i, w] of full.entries()) expect(w.svg).toBeGreaterThan(compact[i]!.svg);
  expect(full.some((w) => w.svg > w.room)).toBe(true);
  // Parts stay clickable full size.
  await schematic(page).getByRole("group", { name: "Tweeter network" }).getByRole("button").nth(0).click();
  await expect(page.locator('#panel-system section.xo-way[aria-label="Tweeter"]').getByRole("textbox", { name: "C1 capacitance" })).toBeFocused();
  await toCharts(page);
  await schematic(page).getByRole("button", { name: "Fit to width" }).click();
  expect((await widths()).map((w) => w.svg)).toEqual(compact.map((w) => w.svg));
});

test("a notch after a part across doesn't write its values over that part's (#1719 item 2)", async ({ page, isMobile }) => {
  await threeWay(page);
  const mid = page.locator('#panel-system section.xo-way[aria-label="Mid"]');
  await mid.getByRole("button", { name: "Add part…" }).click();
  await page.getByRole("menuitem", { name: /^Notch in line/ }).click();
  if (isMobile) await settled(page);
  await toCharts(page);
  const net = schematic(page).getByRole("group", { name: "Mid network" });
  await expect(net.getByText("10 µF", { exact: true })).toHaveCount(1);
  const overlaps = await net.locator("text.xo-sch-value").evaluateAll((els) => {
    const at = els.map((e) => ({ t: e.textContent, b: e.getBoundingClientRect() }));
    return at.flatMap((p, i) => at.slice(i + 1).flatMap((q) => (Math.min(p.b.right, q.b.right) - Math.max(p.b.left, q.b.left) > 1 && Math.min(p.b.bottom, q.b.bottom) - Math.max(p.b.top, q.b.top) > 4 ? [`${p.t} / ${q.t}`] : [])));
  });
  expect(overlaps).toEqual([]);
});
