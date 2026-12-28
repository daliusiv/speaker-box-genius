import { expect, test, type Page } from "@playwright/test";
import { SURFACES, TWO_WAY } from "./surfaces.ts";
import { openSystem, settled, start, choose, pickView, openView } from "./nav.ts";

/** Open the app on System (one way: Input, the way's parts, Listening). */
async function system(page: Page) {
  await start(page);
  await openSystem(page);
  await page.locator("#panel-system .ui-section").first().waitFor();
}

const row = (page: Page, title: string) => page.locator("#panel-system .ui-section").filter({ has: page.locator("summary", { hasText: title }) }).first();

test("System at one way: Input, the way's card and Listening; no Crossover card", async ({ page }) => {
  await system(page);
  await expect(page.locator("#panel-system .ui-card-title")).toHaveText(["Input", "Woofer", "Listening"]);
  await expect(page.locator("#panel-system .xo-way")).toHaveCount(1);
  await expect(page.locator("#panel-system").getByText("Crossover point")).toHaveCount(0);
  await expect(page.locator("#panel-system").getByRole("button", { name: "Match levels" })).toHaveCount(0);
  const hp = row(page, "High-pass");
  await expect(hp.locator(".ui-section-value")).toHaveText("Off");
  await hp.locator("summary").click();
  await choose(hp, "Filter", "Butterworth");
  // The frequency first: at the panel's width "Butterworth 24 dB/oct · …" cut it off (#1719 item 4).
  const value = hp.locator(".ui-section-value");
  await expect(value).toHaveText(/^\d+ Hz · 12 dB\/oct$/);
  await hp.locator("summary").click();
  expect(await value.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test("System, a subwoofer-only speaker: the folded Low-pass row starts with its frequency (#1719 item 7)", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const sub = { ...DEFAULT_STATE, lowPass: { ...DEFAULT_STATE.lowPass, on: true }, speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w) => ({ ...w, role: "subwoofer" as const })) } };
  await start(page, "/app/#" + encodeState(sub));
  await openSystem(page);
  const value = row(page, "Low-pass").locator(".ui-section-value");
  await expect(value).toHaveText("80 Hz · 24 dB/oct");
  expect(await value.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test("System: + Filter adds an EQ filter that shows its values, On first", async ({ page }) => {
  await system(page);
  const eq = row(page, "EQ");
  await eq.locator("summary").click();
  await eq.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("menuitem", { name: "Peaking" }).click();
  const filter = eq.locator(".ui-disclosure").first();
  await expect(filter.locator(".ui-disclosure-value")).toHaveText("40 Hz · −3 dB · Q 2");
  await filter.locator("summary").click();
  await expect(filter.locator(".ui-field-label").first()).toHaveText("On");
  await expect(eq.locator(".ui-section-value")).toHaveText("1 filter");
});

test("System: Add part… puts a part on the way, its row flashes; its charts say they run through it", async ({ page }) => {
  await system(page);
  const way = page.locator("#panel-system .xo-way");
  await way.getByRole("button", { name: "Add part…" }).click();
  await page.getByRole("menuitem", { name: "Coil in line" }).click();
  await expect(way.locator(".xo-part")).toHaveCount(1);
  // The new part's row lights up for a moment.
  await expect(way.locator('.xo-part[data-part="0"]')).toHaveAttribute("data-flash", "");
  await expect(way.locator('.xo-part[data-part="0"]')).not.toHaveAttribute("data-flash", { timeout: 5000 });
  await pickView(page, /Woofer/);
  await settled(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await expect(page.locator(".chart-parts-hint")).toContainText("crossover part");
});

test("System: Free-standing shows the baffle step; Compensate sets one low shelf, Off removes it", async ({ page }, info) => {
  await system(page);
  await row(page, "Mounting").locator("summary").click();
  // A new single-driver project starts In a wall, as WinISD; the card says so.
  await row(page, "Mounting").getByRole("button", { name: /^Mounting: / }).click();
  await expect(page.getByRole("menuitemradio", { name: /^In a wall/ })).toContainText("As WinISD");
  await expect(page.getByRole("menuitemradio", { name: /^Free-standing/ })).toContainText("Real speakers");
  await page.keyboard.press("Escape");
  await choose(row(page, "Mounting"), "Mounting", "Free-standing");
  const step = row(page, "Baffle step");
  await expect(step.locator(".ui-section-value")).toContainText("Hz");
  await step.locator("summary").click();
  const compensate = step.getByRole("button", { name: "Compensate" });
  await expect(compensate).toContainText("Off");
  await compensate.click();
  if (info.project.name === "phone") await expect(page.locator('dialog[aria-label="Compensate"]')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-4-${info.project.name}.png` });
  await page.getByRole("menuitemradio", { name: "+3 dB (near a wall)" }).click();
  await expect(row(page, "EQ").locator(".ui-section-value")).toHaveText("1 filter");
  await expect(compensate).toContainText("+3 dB");
  // Picking again replaces the shelf, never stacks a second one.
  await compensate.click();
  await page.getByRole("menuitemradio", { name: "+6 dB (free-standing)" }).click();
  await expect(row(page, "EQ").locator(".ui-section-value")).toHaveText("1 filter");
  await expect(compensate).toContainText("+6 dB");
  await compensate.click();
  await page.getByRole("menuitemradio", { name: "Off" }).click();
  await expect(row(page, "EQ").locator(".ui-section-value")).toHaveText("None");
  await expect(compensate).toContainText("Off");
});

test("System: the Input card with EQ open", async ({ page }) => {
  await system(page);
  const eq = row(page, "EQ");
  await eq.locator("summary").click();
  await eq.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("menuitem", { name: "Peaking" }).click();
  await page.mouse.move(0, 0);
  await expect(page.locator("#panel-system .ui-card").first()).toHaveScreenshot("input-card.png");
});

test("System on phones: controls look at least 34 px and take taps across 44 px; no sideways scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await system(page);
  for (const t of ["High-pass", "EQ", "Mounting"]) await row(page, t).locator("summary").click();
  await choose(row(page, "High-pass"), "Filter", "Butterworth");
  await choose(row(page, "Mounting"), "Mounting", "Free-standing");
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const panel = document.querySelector("#panel-system")!;
    const name = (el: Element) => `${el.className} "${el.textContent?.trim().slice(0, 20)}"`;
    for (const el of panel.querySelectorAll(".ui-section .ui-button:not([data-size=sm]), .ui-section .ui-number")) {
      const h = el.getBoundingClientRect().height;
      if (el.checkVisibility() && h > 0 && h < 34) out.push(`${name(el)} looks ${h} px`);
    }
    for (const el of panel.querySelectorAll(".ui-section .ui-button, .ui-section .ui-number input, .ui-section .ui-switch")) {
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

test("System: Charts at switches between the drive and 2.83 V; at 2.83 V the drive's controls are hidden and it isn't changed (#791)", async ({ page }, info) => {
  await system(page);
  // Phones: the charts (and the drive) are on the bottom bar's Charts.
  if (info.project.name === "phone") await page.getByRole("tab", { name: /^\s*Charts\s*$/ }).locator("visible=true").first().click();
  const spl = page.locator('figure[data-chart="system-spl"]');
  await expect(spl).toContainText("1 W, on the listening axis");
  const bar = page.locator(".drive-bar").locator("visible=true").first();
  if (info.project.name === "phone") {
    await bar.locator(".drive-chip").click();
    const sheet = page.locator(".drive-sheet");
    await sheet.getByRole("radiogroup", { name: "Charts at" }).getByRole("radio", { name: "2.83 V" }).click();
    // At 2.83 V the sheet has no drive to set: just what the warnings use.
    await expect(sheet.getByRole("radio", { name: "Watts" })).toHaveCount(0);
    await expect(sheet).toContainText("Xmax warnings use your drive: 1 W");
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(bar.locator(".drive-chip")).toHaveText("2.83 V");
  } else {
    await bar.getByRole("radiogroup", { name: "Charts at" }).getByRole("radio", { name: "2.83 V" }).click();
    await expect(bar).toContainText("Xmax warnings use your drive: 1 W");
  }
  // Nothing in the bar looks live but changes no chart.
  await expect(bar.locator('input[type="range"]')).toHaveCount(0);
  await expect(bar.getByRole("group", { name: "Drive by" })).toHaveCount(0);
  await expect(spl).toContainText("2.83 V reference, on the listening axis");
  if (info.project.name !== "phone") {
    await bar.getByRole("button", { name: "Change" }).click();
    await expect(bar.locator('input[type="range"]')).toBeVisible();
    await expect(spl).toContainText("1 W, on the listening axis");
    await bar.getByRole("radiogroup", { name: "Charts at" }).getByRole("radio", { name: "2.83 V" }).click();
  }
  // The way's own tab still has its drive.
  await pickView(page, /Woofer/);
  await expect(page.locator(".drive-bar").locator("visible=true").first()).toContainText("1 W");
});

test("Share from System on a one-way speaker: the image uses the boxes' charts; System comes back on close (#777)", async ({ page }, info) => {
  await system(page);
  // Phones: Share is in the Menu.
  if (info.project.name === "phone") {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /^Share/ }).click();
  } else await page.locator("header .share-button").click();
  const win = page.locator(".share-window");
  await expect(win.locator("img").first()).toBeVisible({ timeout: 30000 });
  // Behind the window: the way's box charts (marked for the image), not System's.
  await expect(page.locator("figure.chart[data-forum]").first()).toBeAttached();
  await win.getByRole("button", { name: "Close" }).first().click();
  await expect(openView(page, "System")).toBeVisible();
});

test("#993: a three-way's System draws without duplicate React keys", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const { addWay, newWay } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const mid = addWay(DEFAULT_STATE, "mid", newWay({ driverName: "Test mid", ts: { ...DEFAULT_STATE.ts, fs: 70, qms: 3, qes: 0.5, vas_l: 3, re: 5.6, sd_cm2: 50 }, designs: [{ ...newDesign("sealed", []), vb_l: 2.4 }] }));
  if (typeof mid === "string") throw new Error(mid);
  const three = addWay(mid.state, "tweeter", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 7 }, designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  if (typeof three === "string") throw new Error(three);
  await start(page, "/app/#" + encodeState(three.state));
  await openSystem(page);
  await expect(page.locator("#panel-system .xo-way")).toHaveCount(3);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await page.locator(".system-charts").first().waitFor();
  expect(errors.filter((e) => /same key/.test(e))).toEqual([]);
});

test("Share from a way's tab on a two-way: the image is the speaker's, drawn from System; the way comes back on close", async ({ page }, info) => {
  test.setTimeout(90_000);
  const { addWay, newWay } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const two = addWay(DEFAULT_STATE, "tweeter", newWay({ driverName: "Test tweeter", ts: { ...DEFAULT_STATE.ts, fs: 700, qms: 2, qes: 0.6, vas_l: 0.05, re: 5.6, sd_cm2: 7 } }));
  if (typeof two === "string") throw new Error(two);
  await start(page, "/app/#" + encodeState(two.state));
  await pickView(page, /Tweeter/);
  if (info.project.name === "phone") {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /^Share/ }).click();
  } else await page.locator("header .share-button").click();
  // Behind the window: System, whose charts the image is made from.
  await expect(openView(page, "System")).toBeVisible();
  const win = page.locator(".share-window");
  await expect(win.locator("img").first()).toBeVisible({ timeout: 45_000 });
  await win.getByRole("button", { name: "Close" }).first().click();
  await expect(openView(page, "Tweeter")).toBeVisible();
});

test("#1345 items 21, 22: on a phone System › Charts shows the first chart, the Power bar under it, then one chart at a time by tab", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay } = await import("../src/speaker.ts");
  const two = addWay(DEFAULT_STATE, "tweeter");
  if (typeof two === "string") throw new Error(two);
  await start(page, "/app/#" + encodeState(two.state));
  await openSystem(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  const bar = page.locator(".system-phone-bar");
  await expect(bar.locator(".drive-bar")).toBeVisible();
  const first = page.locator(".system-cell:not([hidden])").first();
  expect((await first.boundingBox())!.y).toBeLessThan((await bar.boundingBox())!.y);
  const tabs = bar.getByRole("tablist", { name: "Charts" }).getByRole("tab");
  expect(await tabs.count()).toBeGreaterThan(1);
  // One chart under the tabs at a time.
  await expect(page.locator(".system-cell:not([hidden])")).toHaveCount(2);
  const second = (await tabs.nth(1).textContent())!.trim();
  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".system-cell:not([hidden])")).toHaveCount(2);
  expect(second.length).toBeGreaterThan(0);
  // Every chart has a tab, not only the slots' (a phone's titles aren't menus): one in no slot opens under the tabs.
  const off = bar.getByRole("tablist", { name: "Charts" }).getByRole("tab", { name: "Directivity vertical" });
  await off.click();
  await expect(off).toHaveAttribute("aria-selected", "true");
  const shown = page.locator(".system-cell:not([hidden])");
  await expect(shown).toHaveCount(2);
  expect((await shown.nth(1).boundingBox())!.y).toBeGreaterThan((await bar.boundingBox())!.y);
});

test("#1345 item 10: the drive's unit switches W ↔ V; its tooltip carries the sum", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "phones keep their drive sheet");
  await system(page);
  const bar = page.locator(".drive-bar").locator("visible=true").first();
  const unit = bar.getByRole("button", { name: "Switch to volts" });
  await expect(unit).toHaveText("W");
  await expect(unit).toHaveAttribute("title", /^Click to switch to volts\. .* W = .* V into/);
  await unit.click();
  await expect(bar.getByRole("button", { name: "Switch to watts" })).toHaveText("V");
  await expect(bar.getByRole("radiogroup", { name: "Drive by" })).toHaveCount(0);
});

test("System › Ways: an old link's switched-off parts are faded rows marked off, under \"Parts switched off\" (#1510)", async ({ page }) => {
  const { readFileSync } = await import("node:fs");
  const cases = JSON.parse(readFileSync(new URL("../../headless/test/v1.4.0-projects.json", import.meta.url), "utf8")).cases as { name: string; long: string }[];
  // A v1.4.0 link with its passive filter switched off: L1 and C1 on the woofer, both off.
  await start(page, "/app/#" + cases.find((c) => c.name === "pas_off_filled")!.long);
  await openSystem(page);
  const way = page.locator("#panel-system .xo-way");
  await expect(way.locator(".xo-filter")).toHaveText("Parts switched off: the driver straight from the amplifier");
  await expect(way.locator(".xo-part[data-off]")).toHaveCount(2);
  await expect(way.locator(".xo-part-name b")).toHaveText(["L1 · off", "C1 · off"]);
});

/** A two-way speaker's System, on Ways or Parts. */
async function twoWay(page: Page, tab: "Ways" | "Parts") {
  await start(page, `/app/${TWO_WAY}`);
  await openSystem(page, tab);
  await settled(page);
}

test("#1725 item 9: System's first card is 15 px under the tabs, as on a way's tabs", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a phone has no tabs there");
  await twoWay(page, "Ways");
  for (const tab of ["Ways", "Parts"] as const) {
    await openSystem(page, tab);
    const tabs = (await page.locator(".system-tabs").boundingBox())!;
    const card = (await page.locator(".layout > .panel .ui-card").filter({ visible: true }).first().boundingBox())!;
    expect(Math.abs(card.y - tabs.y - tabs.height - 15)).toBeLessThanOrEqual(1);
  }
});

test("#1725 item 10: 12 px above and below the Crossover card's buttons; Match levels is as wide as the two over it (#1935), stacked they are equally wide", async ({ page }) => {
  await twoWay(page, "Ways");
  const row = page.locator(".xo-start");
  const boxes = async () => {
    const at = async (name: string) => (await row.getByRole("button", { name }).boundingBox())!;
    return { a: await at("Build crossover"), t: await at("Tune parts"), m: await at("Match levels") };
  };
  const below = async () => (await page.locator(".ui-field", { hasText: "Zobels" }).first().boundingBox())!.y;
  // A card wide enough for two in a row, then one that isn't.
  await row.evaluate((r) => (r.parentElement!.style.width = "374px"));
  const wide = await boxes();
  expect(wide.t.y).toBeCloseTo(wide.a.y, 0);
  expect(wide.m.y).toBeGreaterThan(wide.a.y);
  expect(wide.m.x).toBeCloseTo(wide.a.x, 0);
  expect(wide.m.width).toBeCloseTo(wide.t.x + wide.t.width - wide.a.x, 0);
  expect((await below()) - wide.m.y - wide.m.height).toBeCloseTo(12, 0);
  await row.evaluate((r) => (r.parentElement!.style.width = "220px"));
  const tight = await boxes();
  expect(tight.t.y).toBeGreaterThan(tight.a.y);
  expect(tight.m.y).toBeGreaterThan(tight.t.y);
  expect(tight.t.width).toBeCloseTo(tight.a.width, 0);
  expect(tight.m.width).toBeCloseTo(tight.a.width, 0);
  expect((await below()) - tight.m.y - tight.m.height).toBeCloseTo(12, 0);
});

test("#1725 item 24: a value the app works out is bold in Build as in Boxes; a link is not", async ({ page }) => {
  const build = await SURFACES["build-vent"]!.open(page);
  const weight = (label: string) => build.locator(".ui-field", { hasText: label }).first().locator(".ui-value-row-value").evaluate((v) => getComputedStyle(v).fontWeight);
  expect(await weight("Farther than the cone")).toBe("600");
  expect(await weight("Vb")).toBe("600");
  expect(await weight("Built for")).toBe("400");
});

test("#1710: Parts › Snap values is a dropdown; a rounded part shows its exact value (#1719 item 6)", async ({ page }) => {
  await twoWay(page, "Ways");
  await page.getByRole("button", { name: "Build crossover" }).click();
  await openSystem(page, "Parts");
  await choose(page.locator(".system-panel").filter({ hasText: "Parts list" }), "Snap values", "E12");
  await expect(page.getByRole("button", { name: "Snap all to E12" })).toBeVisible();
  await expect(page.locator(".parts-value small").first()).toHaveText(/^\s*\(exact [\d.]+\s(mH|µF)\)$/);
});

test("System › Settings › Voice coil, Heated by the drive with two ways: each way's line wraps, so neither the panel nor the page scrolls sideways (#1862)", async ({ page }) => {
  const { encodeState, decodeStateAny } = await import("../src/state.ts");
  const s = (await decodeStateAny(TWO_WAY.slice(1)))!;
  await start(page, "/app/#" + encodeState({ ...s, settings: { ...s.settings, coilMode: "heated" } }));
  await openSystem(page, "Settings");
  const table = page.locator("table.per-way-coil").first();
  await expect(table.locator("td").first()).toContainText("heated by its share of the drive");
  const body = table.locator("xpath=..");
  expect(await body.evaluate((b) => b.scrollWidth <= b.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
