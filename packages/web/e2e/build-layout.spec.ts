import { expect, test, type Page } from "@playwright/test";
import { buildView, openBuild, openSystem, start, pickView } from "./nav.ts";

/**
 * Build from a phone to 4K (#995): Front | Side side by side, the cut list's Cutouts column and
 * sheet beside it, mounting per way and per passive-radiator group in the side panel.
 */
type State = import("../src/state.ts").AppState;

async function open(page: Page, s: State) {
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(s));
  await openBuild(page);
  await page.locator("#panel-build .ui-card").first().waitFor();
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
}

/** The demo's PR box as the speaker's box, in the mockup's 37 × 46 × 42 cm cabinet (PRs go one per side). */
async function prDemo(extra?: { count: number }): Promise<State> {
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const designs = DEFAULT_STATE.designs.map((d) => (d.kind === "pr" && extra ? { ...d, extra: [{ prName: "Example PR-8", count: extra.count, addedMass_g: 0, params: { ...d.params, sd_cm2: 200 } }] } : d));
  const pr = designs.find((d) => d.kind === "pr")!;
  let s = { ...DEFAULT_STATE, designs } as State;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  return { ...s, volume: { ...s.volume, shape: "box", width_cm: 37, height_cm: 46, depth_cm: 42, wall_mm: 18, link: pr.id } };
}

/** Build's Ways card: one row per way (driver, mounting, PRs and box; Dalius 4 Dec: not in a Front baffle card). */
const ways = (page: Page) => page.locator("#panel-build .ui-card", { has: page.getByRole("heading", { name: "Ways", exact: true }) });

/** Open a way's row in the Ways card (a row already open stays open); returns it. */
async function openWay(page: Page, name: string) {
  const row = ways(page).locator("details.ui-section").filter({ has: page.locator("summary", { hasText: name }) });
  if ((await row.getAttribute("open")) === null) await row.locator("summary").click();
  await expect(row).toHaveAttribute("open", "");
  return row;
}

for (const width of [2560, 1600, 1280]) {
  test(`Build at ${width} px: Front | Side side by side, the sheet beside the cut list`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop widths");
    await page.setViewportSize({ width, height: 1400 });
    await open(page, await prDemo());
    const views = page.locator(".build-views");
    await expect(views.getByRole("radio", { name: "2D" })).toBeChecked();
    await expect(views.locator("svg.build-front")).toBeVisible();
    await expect(views.locator("svg.build-side")).toBeVisible();
    const [front, side] = [await views.locator("svg.build-front").boundingBox(), await views.locator("svg.build-side").boundingBox()];
    expect(Math.abs(front!.y - side!.y)).toBeLessThan(8);
    // The layout warning sits in Views.
    await expect(views).toContainText("don't fit beside the driver");
    const cut = page.locator(".build-sheet");
    const [table, sheet] = [await cut.locator(".cut-table:not(.views-table)").boundingBox(), await cut.locator(".build-sheets").boundingBox()];
    if (width >= 1600) expect(sheet!.x).toBeGreaterThan(table!.x + table!.width - 1);
    // Extra width goes to the sheet drawing, not the table.
    if (width === 2560) {
      expect(table!.width).toBeLessThanOrEqual(720);
      expect(sheet!.width).toBeGreaterThan(table!.width);
    }
    await expect(page.locator(".ui-card", { has: page.getByRole("heading", { name: "Cut list" }) }).locator(".ui-card-head").getByRole("button", { name: /Export/ })).toBeVisible();
    await expect(page.locator("main")).toHaveScreenshot(`build-layout-${width}.png`, { maxDiffPixelRatio: 0.01 });
  });
}

test("Build on a phone: Views tab one view at a time with the warning; Cut list stacked, Export at its foot", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones");
  await open(page, await prDemo());
  await page.locator(".phone-tabs").getByRole("tab", { name: /Views/ }).click();
  await expect(page.locator(".build-views").getByRole("radio", { name: "Front" })).toBeChecked();
  await expect(page.locator(".build-views")).toContainText("don't fit beside the driver");
  await page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ }).click();
  await expect(page.locator(".build-cut .bd-foot").getByRole("button", { name: /Export/ })).toBeVisible();
  await expect(page.locator(".build-sheet .cut-table:not(.views-table) th").last()).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("PRs in the Woofer's Ways row: Position is the box's own setting, one block per group, flush → flange depth to measure", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await open(page, await prDemo({ count: 1 }));
  const panel = await openWay(page, "Woofer");
  // These PRs don't fit beside the driver in this cabinet: Wall shows where Build put them, and a Checks line says why (#1065, U2).
  const g1 = panel.locator(".build-pr-group").first();
  await expect(g1.getByRole("button", { name: "Wall: Both sides" })).toBeVisible();
  await expect(g1).toContainText("2 passive radiators don't fit beside the driver");
  await expect(panel.locator(".build-pr-group")).toHaveCount(2);
  const p2 = panel.locator(".build-pr-group").nth(1);
  await expect(p2).toContainText("P2");
  await p2.getByLabel("Cutout ⌀").fill("182");
  await p2.getByRole("switch").click();
  await expect(p2.getByLabel("Flange depth")).toHaveValue("");
  await expect(page.locator(".cut-table:not(.views-table)")).toContainText("⌀182 PR");
  await expect(page.locator(".cut-table:not(.views-table)")).toContainText("depth: measure the flange");
  // Rear mount: the cutout is the rear one, and the net volume doesn't move (D6).
  const p1 = panel.locator(".build-pr-group").first();
  await p1.getByRole("radio", { name: "Rear" }).click();
  await expect(p1.getByLabel("Rear cutout ⌀")).toBeVisible();
  await expect(p1).toContainText("The net volume doesn't change");
  // The link carries both groups' mounting (the address follows the project a moment later).
  const { decodeStateAny } = await import("../src/state.ts");
  await expect
    .poll(async () => {
      const v = (await decodeStateAny(new URL(page.url()).hash))?.volume;
      return [v?.prs?.[0]?.mount, v?.prs?.[1]?.cutout_mm];
    })
    .toEqual(["rear", 182]);
  const url = page.url();
  const again = await page.context().newPage();
  await again.goto(url);
  await again.keyboard.press("Escape");
  await openBuild(again);
  await openWay(again, "Woofer");
  await expect(again.locator("#panel-build .build-pr-group").nth(1).getByLabel("Cutout ⌀")).toHaveValue("182");
  await expect(again.locator("#panel-build .build-pr-group").first().getByLabel("Rear cutout ⌀")).toBeVisible();
  // Keeping them there sets the box's own wall: the Checks line goes.
  await panel.locator(".build-pr-group").first().getByRole("button", { name: "Keep them there" }).click();
  await expect(panel.locator(".build-pr-group").first()).not.toContainText("don't fit beside the driver");
  await expect(ways(page).locator("details.ui-section")).toHaveCount(1);
  await expect(ways(page).locator("details.ui-section summary")).not.toContainText("P1");
  await expect.poll(async () => ((await decodeStateAny(new URL(page.url()).hash))?.designs.find((d) => d.kind === "pr") as { vent?: { wall: string } } | undefined)?.vent?.wall).toBe("sides");
});

test("3-way: the Mid's, Tweeter's and Woofer's Ways rows hold their mounting; the tweeter's cutout is typed; a mid in its own box gets a box inside", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  const { DEFAULT_STATE, newDesign } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  let s = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "box" } } as State;
  // A mid's depth (70 mm): the example driver is a 10″ woofer, too deep for a 6 L box across this cabinet (#1301 item 1: the room behind its motor is kept).
  const m = addWay(s, "mid", newWay({ designs: [{ ...newDesign("sealed", []), id: "m", vb_l: 6 }], volume: { ...s.volume, driverDepth_mm: 70 } }));
  if (typeof m === "string") throw new Error(m);
  const t = addWay(m.state, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  if (typeof t === "string") throw new Error(t);
  s = t.state;
  await open(page, s);
  // The Mid has a box of its own here (not a chamber): the cabinet gives it a box inside, and its row holds its mounting.
  const mid = await openWay(page, "Mid");
  await expect(mid.locator("summary")).toContainText("Box inside");
  await expect(mid.getByLabel("Cutout ⌀")).toBeVisible();
  await expect(page.locator(".build-sheet")).not.toContainText("own box isn't in this cut list");
  const tweeter = await openWay(page, "Tweeter");
  await expect(tweeter.getByLabel("Cutout ⌀")).toHaveValue("");
  await expect(page.locator(".cut-table:not(.views-table)")).toContainText("⌀ ? tweeter · type it from the datasheet");
  await tweeter.getByLabel("Cutout ⌀").fill("75");
  await expect(page.locator(".cut-table:not(.views-table)")).toContainText("⌀75 tweeter");
  const woofer = await openWay(page, "Woofer");
  await woofer.getByRole("switch", { name: /Flush/ }).or(woofer.locator(".ui-field", { hasText: "Flush" }).getByRole("switch")).first().click();
  await expect(page.locator(".cut-table:not(.views-table)")).toContainText(/⌀\d+ woofer · recess ⌀\d+ × [\d.]+ mm/);
});

test("Export: the PDF has the Cutouts column and no fields", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await open(page, await prDemo());
  await page.locator(".build-sheet").locator("xpath=ancestor::section[1]").getByRole("button", { name: /Export/ }).click();
  await page.getByRole("menuitem", { name: "Cut list only" }).click();
  const printed = page.locator("#print-root");
  await expect(printed.locator(".cut-table:not(.views-table) th").last()).toHaveText("Cutouts");
  await expect(printed.locator(".ui-field")).toHaveCount(0);
  await expect(printed.locator(".cut-table:not(.views-table)")).toContainText("PR, one per side");
});

test("a car wedge gets a Ways card with the mounting fields; an infinite baffle's board a cutout field", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  const s = await prDemo();
  await open(page, { ...s, volume: { ...s.volume, shape: "wedge" } });
  const card = await openWay(page, "Woofer");
  await expect(card.getByLabel("Cutout ⌀").first()).toBeVisible();
  await expect(card.getByRole("radio", { name: "Rear" }).first()).toBeVisible();
  const { DEFAULT_STATE, newDesign } = await import("../src/state.ts");
  let ib = { ...DEFAULT_STATE, designs: [{ ...newDesign("ib", []), id: "b" }] } as State;
  ib = { ...ib, speaker: { ...ib.speaker, ways: ib.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "b" } : w)) } };
  await open(page, ib);
  await expect(page.locator("#panel-build").getByLabel("Woofer cutout ⌀")).toBeVisible();
  await expect(page.locator("#panel-build").getByRole("radio", { name: "Rear" })).toHaveCount(0);
  await buildView(page, "Side");
});

test("Checks › Show in Build lands on the layout warning in Views (desktop and phone)", async ({ page }) => {
  const s = await prDemo();
  // PRs too big for any wall of a small box. Build reports the cut list's issues while it is open: a
  // phone opens Checks from the warning's marker in Views, a desktop from the badge.
  await open(page, { ...s, volume: { ...s.volume, width_cm: 26, height_cm: 30, depth_cm: 26 } });
  const phone = (page.viewportSize()?.width ?? 1280) < 768;
  if (phone) {
    await page.locator(".phone-tabs").getByRole("tab", { name: /Views/ }).click();
    await page.getByRole("button", { name: /fit on any wall: show in Checks/ }).first().click();
  } else await page.locator(".speaker-bar .ck-badge").first().click();
  const where = phone ? page.locator("dialog.ck-sheet[open]") : page.getByRole("complementary", { name: "Checks" });
  const row = where.locator(".ck-row", { hasText: "fit on any wall" }).first();
  const show = row.getByRole("button", { name: "Show in Build" });
  if (!(await show.isVisible())) await row.locator(".ck-line").click();
  await show.click();
  if (phone) await expect(page.locator(".phone-tabs").getByRole("tab", { name: /Views/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".build-views")).toContainText("fit on any wall");
});

test("imperial: sheet presets in feet, W / H / Kerf, the panel area and the Cutouts column in inches", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  const s = await prDemo();
  await open(page, { ...s, settings: { ...s.settings, units: "imperial" } });
  const sheets = page.locator(".build-sheets");
  await expect(sheets.getByRole("button", { name: /^Sheet:/ })).toContainText("8 × 4 ft");
  await expect(sheets.getByLabel("W", { exact: true })).toHaveValue(/^96\.0/);
  await expect(sheets.locator(".build-usage")).toHaveText(/^1 sheet · [\d.]+ ft² of panels · \d+ % used$/);
  const holes = page.locator(".build-sheet .cut-holes:not([data-empty])");
  await expect(holes.first()).toContainText("⌀");
  await expect(holes.filter({ hasText: /\bmm\b|[0-9]{3}/ })).toHaveCount(0);
});

test("MTM: the way's Spacing in its Ways row, both drivers in one Cutouts cell", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  const s = await prDemo();
  await open(page, { ...s, drivers: 2, wiring: "series", volume: { ...s.volume, height_cm: 70 } } as State);
  await openWay(page, "Woofer");
  await expect(page.locator("#panel-build").getByLabel("Spacing")).toBeVisible();
  await expect(page.locator(".build-sheet .cut-holes").filter({ hasText: /2× ⌀\d+ (driver|woofer)/i })).toHaveCount(1);
});

test("3840 px: way charts, System and Build stop at 2400 px, centred", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop widths");
  await page.setViewportSize({ width: 3840, height: 2160 });
  const capped = async (name: string) => {
    const box = (await page.locator(".layout").boundingBox())!;
    expect(box.width, name).toBeLessThanOrEqual(2400);
    expect(Math.abs(box.x - (3840 - box.width) / 2), name).toBeLessThan(2);
    await info.attach(`${name}-3840`, { body: await page.screenshot(), contentType: "image/png" });
  };
  await open(page, await prDemo());
  await capped("build");
  await pickView(page, 0);
  await capped("way-charts");
  await openSystem(page);
  await capped("system");
});

/** A dropdown's choices: the window on a phone (checked open), the list under the field from 768 px. */
async function opened(page: Page, name: string) {
  if ((page.viewportSize()?.width ?? 1280) < 768) {
    const win = page.locator(`dialog[aria-label="${name}"]`);
    await expect(win).toBeVisible();
    return win;
  }
  return page.getByRole("menu", { name });
}

test("Sheet on a phone: the sizes in a window; Custom jumps to W, also when Custom is already picked", async ({ page }, info) => {
  await open(page, await prDemo());
  const cut = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  if (await cut.isVisible()) await cut.click();
  const sheets = page.locator(".build-sheets");
  const sheet = sheets.getByRole("button", { name: /^Sheet:/ });
  const w = sheets.getByLabel("W", { exact: true });
  await expect(sheet).toHaveText("8 × 4 ft");
  await sheet.click();
  const list = await opened(page, "Sheet");
  await expect(list.getByRole("menuitemradio")).toHaveCount(4);
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-5-${info.project.name}.png` });
  await list.getByRole("menuitemradio", { name: "Custom" }).click();
  await expect(w).toBeFocused();
  await w.fill("2000");
  await w.press("Enter");
  await expect(sheet).toHaveText("Custom");
  await sheet.click();
  await (await opened(page, "Sheet")).getByRole("menuitemradio", { name: "Custom" }).click();
  await expect(w).toBeFocused();
});

test("Position (a PR box in a cabinet that isn't a box) opens as a window on a phone and sets the box's position", async ({ page }, info) => {
  const s = await prDemo();
  await open(page, { ...s, volume: { ...s.volume, shape: "cylinder" } });
  const row = await openWay(page, "Woofer");
  const position = row.getByRole("button", { name: /^Position:/ });
  await position.click();
  const list = await opened(page, "Position");
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-10-${info.project.name}.png` });
  await list.getByRole("menuitemradio", { name: "On the back" }).click();
  await expect(position).toHaveText("Back");
});

test("Built as: the Mid's field opens as a window on a phone and sets a section across the cabinet", async ({ page }, info) => {
  const { DEFAULT_STATE, newDesign } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  let s = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "box" } } as State;
  const m = addWay(s, "mid", newWay({ designs: [{ ...newDesign("sealed", []), id: "m", vb_l: 6 }], volume: { ...s.volume, driverDepth_mm: 70 } }));
  if (typeof m === "string") throw new Error(m);
  const t = addWay(m.state, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  if (typeof t === "string") throw new Error(t);
  s = t.state;
  await open(page, s);
  const mid = await openWay(page, "Mid");
  const built = mid.getByRole("button", { name: /^Built as:/ });
  await built.click();
  const list = await opened(page, "Built as");
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-11-${info.project.name}.png` });
  await list.getByRole("menuitemradio", { name: /^A section across the cabinet/ }).click();
  await expect(built).toHaveText("Section");
});

for (const from of ["the card's Export", "Save & Export"] as const)
  test(`Build › Cut list at 2560 px: the PDF's part names are sized for the paper, not for the wide drawing (${from})`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop widths");
    await page.setViewportSize({ width: 2560, height: 1400 });
    await open(page, await prDemo());
    const cut = page.locator(".ui-card", { has: page.getByRole("heading", { name: "Cut list" }) });
    const onScreen = await cut.locator("svg.sheet-svg").first().evaluate((e) => e.clientWidth);
    expect(onScreen).toBeGreaterThan(480);
    const pdf = page.waitForEvent("download");
    if (from === "Save & Export") {
      await page.locator("header").getByRole("button", { name: "Menu" }).click();
      await page.getByRole("menuitem", { name: /Save & Export/ }).click();
      const d = page.locator("dialog[open]").last();
      await d.getByRole("radio", { name: /^Cut list/ }).click();
      await d.locator(".ui-sheet-foot .ui-button").first().click();
    } else {
      await cut.getByRole("button", { name: /Export/ }).click();
      await page.getByRole("menuitem", { name: "Cut list only (PDF)" }).click();
    }
    await pdf;
    // 12 px on a 480 px wide drawing, as the PDF had when the drawing was always that wide.
    const sizes = (root: string) =>
      page.locator(`${root} svg.sheet-svg text.sheet-label`).evaluateAll((els, px) => els.map((t) => (Number(t.getAttribute("font-size")) * px) / (t as SVGTextElement).ownerSVGElement!.viewBox.baseVal.width), root === "#print-root" ? 480 : onScreen);
    for (const root of ["#print-root", ".ui-card"]) {
      const got = await sizes(root);
      expect(got.length).toBeGreaterThan(0);
      for (const s of got) expect(s).toBeCloseTo(12, 1);
    }
  });

test("Build › Cut list: no empty row under the fields when no panel fits the sheet", async ({ page }) => {
  const s = await prDemo();
  await open(page, { ...s, volume: { ...s.volume, sheetW_mm: 150, sheetH_mm: 150 } });
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  if (await tab.isVisible()) await tab.click();
  await expect(page.locator(".build-usage")).toContainText("No panel fits");
  await expect(page.locator(".build-sheet-grid")).toHaveCount(0);
});
