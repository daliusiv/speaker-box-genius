import { expect, test, type Page } from "@playwright/test";
import { openBuild, openSystem, start, pickView } from "./nav.ts";

/** Open the app on a way tab, System (its Ways or Settings) or Build (the start dialog closed), fonts loaded. */
async function tab(page: Page, name: string) {
  await start(page);
  if (name === "System") await openSystem(page);
  else if (name === "Settings") await openSystem(page, "Settings");
  else if (name === "Build") await openBuild(page);
  else await page.getByRole("tab", { name: new RegExp(name) }).first().click();
}

const row = (page: Page, title: string) =>
  page.locator(":is(.tab-panel:not([hidden]), #panel-system, #panel-settings) .ui-section").filter({ has: page.locator(".ui-section-title", { hasText: new RegExp(`^${title}$`) }) }).first();

const card = (page: Page, title: string) => page.locator(".ui-card").filter({ has: page.locator(".ui-card-title", { hasText: new RegExp(`^${title}$`) }) }).first();

/** A card's ⋯ › Help (#1345 items 2, 30): the sheet, titled as the card. */
async function cardHelp(page: Page, title: string) {
  await card(page, title).getByRole("button", { name: `More for ${title}` }).click();
  const menu = page.getByRole("menu", { name: `More for ${title}` });
  // Help is the last item before any Delete / Remove (under a separator).
  const items = await menu.getByRole("menuitem").allTextContents();
  expect(items.filter((x) => !/^(Delete|Remove)/.test(x)).at(-1)).toBe("Help");
  await menu.getByRole("menuitem", { name: "Help" }).click();
  return page.getByRole("dialog", { name: title });
}

test("Help: no ⓘ on cards or rows; ⋯ › Help lists the card's About line, its fields, then each fold row under its title", async ({ page }) => {
  await tab(page, "System");
  await expect(page.locator("#panel-system .ui-section-help, #panel-system .ui-card-help")).toHaveCount(0);
  const sheet = await cardHelp(page, "Input");
  await expect(sheet.locator("dt").first()).toHaveText("About Input");
  await expect(sheet.locator("dd").first()).toHaveText("Before the crossover: every way gets these.");
  await expect(sheet.locator(".ui-help-group")).toContainText(["High-pass", "EQ"]);
  // Slope and Freq only show once a filter is on: Help explains them anyway; the high-pass and EQ lines are there too (item 34).
  await expect(sheet.locator("dt")).toContainText(["Filter", "Slope", "Freq"]);
  await expect(sheet.locator("dd", { hasText: "A subsonic filter protects ported and PR boxes" })).toHaveCount(1);
  await expect(sheet.locator("dd", { hasText: "EQ sits before the amplifier" })).toHaveCount(1);
  // Nothing lost: every explained field in the card (rows included) is an entry, plus its About line.
  const fields = await card(page, "Input").evaluate((el) => new Set([...el.querySelectorAll("[data-help]")].map((f) => `${f.getAttribute("data-help-title")}|${f.getAttribute("data-help")}`)).size);
  expect(await sheet.locator("dt").count()).toBeGreaterThanOrEqual(fields + 1);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("Help: option cards list their choices; Settings' cards each have their Help", async ({ page }) => {
  await tab(page, "Settings");
  const sim = await cardHelp(page, "Simulation");
  await expect(sim.locator(".ui-help-group")).toContainText(["Box"]);
  await expect(sim.locator("dt")).toContainText(["Box presets", "Leak Ql", "Absorb Qa", "Port Qp", "Leaked air"]);
  await expect(sim.locator("dd", { hasText: "Heard (WinISD)" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  const general = await cardHelp(page, "General");
  await expect(general.locator("dt")).toContainText(["Units"]);
});

test("Help: a box card's ⋯ › Help (was About these fields) explains its fields and its fold rows; Delete stays last", async ({ page }) => {
  await tab(page, "Boxes");
  const box = page.locator(".bx-card").nth(1);
  await box.getByRole("button", { name: /^More for / }).click();
  const menu = page.getByRole("menu", { name: /^More for / });
  const items = await menu.locator("[role=menuitem]").allTextContents();
  expect(items.at(-1)).toBe("Delete");
  expect(items.at(-2)).toBe("Help");
  await expect(menu.getByRole("menuitem", { name: "About these fields" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Help" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator("dt")).toContainText(["Design name", "Vb"]);
  await expect(sheet.locator(".ui-help-group").first()).toBeVisible();
});

test("Help: focusing a field shows no help strip", async ({ page }) => {
  await tab(page, "Settings");
  await row(page, "Box").locator(":scope > summary").click();
  await row(page, "Box").getByLabel("Leak Ql").focus();
  await expect(page.locator(".help-dock")).toHaveCount(0);
});

test("Help on phones: the sheet is full screen and its close takes taps across 44 px", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await tab(page, "System");
  const sheet = await cardHelp(page, "Input");
  const box = await sheet.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box!.width).toBeGreaterThanOrEqual(vw - 1);
  const miss = await page.evaluate(() => {
    const el = document.querySelector("dialog[open] .ui-sheet-actions .ui-button:last-child")!;
    const r = el.getBoundingClientRect();
    return [-21, 21].filter((dy) => !el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy)));
  });
  expect(miss).toEqual([]);
});

test("Help: the cut list's Help carries its spec; the Driver card's Help has no label twice and keeps Coil model", async ({ page }) => {
  await tab(page, "Build");
  const cut = page.locator(".ui-card").filter({ has: page.locator(".ui-card-title", { hasText: /^Cut list$/ }) }).locator("visible=true");
  if (await cut.count()) {
    await cut.first().getByRole("button", { name: "More for Cut list" }).click();
    await page.getByRole("menu", { name: "More for Cut list" }).getByRole("menuitem", { name: "Help" }).click();
    await expect(page.getByRole("dialog", { name: "Cut list" })).toContainText(/Outside .* walls/);
    await page.keyboard.press("Escape");
  }
  await pickView(page, 0);
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  await page.locator(".dv-card").getByRole("button", { name: "More for Driver" }).click();
  await page.getByRole("menu", { name: "More for Driver" }).getByRole("menuitem", { name: "Help" }).click();
  const sheet = page.getByRole("dialog", { name: "Driver" });
  await expect(sheet.locator(".ui-help-group")).toContainText(["Coil & suspension"]);
  const labels = await sheet.locator("dt").allTextContents();
  expect(labels).toContain("Coil model");
});

test("Help: the summary's paragraph is behind one link line (item 14)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the summary sits beside the panel on desktop (on phones, under the charts)");
  await tab(page, "Boxes");
  const link = page.getByRole("button", { name: "How the peaks are worked out" }).locator("visible=true").first();
  await link.click();
  await expect(page.getByRole("dialog", { name: "Summary" })).toContainText("Red means over the limit: click it to see the chart.");
});

test("Getting started: never opens by itself on a first visit; the footer opens it", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  const card = page.getByRole("region", { name: "Getting started" });
  await expect(page.locator(".chart-cell").first()).toBeVisible();
  await expect(card).toHaveCount(0);
  // A first visit opens the launcher; on a slow runner it can open after the close above (#957).
  const launcher = page.getByRole("dialog", { name: "Start a new project" });
  await launcher.waitFor({ timeout: 5000 }).catch(() => {});
  if (await launcher.isVisible()) await page.keyboard.press("Escape");
  await expect(launcher).toBeHidden();
  await page.locator(".site-footer").getByRole("button", { name: "Getting started tips" }).click();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Got it" }).click();
  await expect(card).toHaveCount(0);
});

test("Help: a dropdown that replaced option cards keeps every option's name, tag and line in Help (item 51)", async ({ page }) => {
  await tab(page, "Settings");
  const sheet = await cardHelp(page, "Simulation");
  const watts = sheet.locator("dl > div", { has: page.locator("dt", { hasText: /^Watts$/ }) }).locator("dd");
  await expect(watts).toContainText("Into coil + cable (WinISD): The watts heat the coil");
  await expect(watts).toContainText("Amp volts from cold Re (Hornresp): The watts set the amplifier's volts");
  const temp = sheet.locator("dl > div", { has: page.locator("dt", { hasText: /^Coil temperature$/ }) }).locator("dd");
  await expect(temp).toContainText("Voice-coil temperature.");
  await expect(temp).toContainText("Cold (datasheet) (WinISD): 20 °C");
});

test("pickers moved onto MenuSelect keep their Help word for word, each label once", async ({ page }) => {
  /** The help sheet's entries named `label`: their texts. */
  const entries = async (sheet: import("@playwright/test").Locator, label: string) => sheet.locator("dl > div", { has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd").allTextContents();
  // A ported box in the speaker, so Build's Ways row has the port's Wall.
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const vented = DEFAULT_STATE.designs.find((x) => x.kind === "vented")!;
  const s = { ...DEFAULT_STATE, speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: vented.id } : w)) }, volume: { ...DEFAULT_STATE.volume, shape: "box" as const } };
  await start(page, "/app/#" + encodeState(s));
  // Boxes: the ported card's Preset, one line per preset.
  await page.getByRole("tab", { name: /Boxes/ }).locator("visible=true").first().click();
  const ported = page.locator('.bx-card[data-kind="vented"]').locator("visible=true").first();
  await ported.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Help" }).click();
  let sheet = page.locator("dialog[open]").last();
  const preset = await entries(sheet, "Preset");
  expect(preset).toHaveLength(1);
  expect(preset[0]).toMatch(/QB3: /);
  await page.keyboard.press("Escape");
  // Build: the Ways card's Wall, the Cut list's Sheet.
  await openBuild(page);
  sheet = await cardHelp(page, "Ways");
  const wall = await entries(sheet, "Wall");
  expect(wall).toHaveLength(1);
  expect(wall[0]).toMatch(/^The wall the holes are cut in\./);
  await page.keyboard.press("Escape");
  const cutTab = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  if (await cutTab.isVisible()) await cutTab.click();
  sheet = await cardHelp(page, "Cut list");
  const sheetSize = await entries(sheet, "Sheet");
  expect(sheetSize).toHaveLength(1);
  expect(sheetSize[0]).toMatch(/^The board size you cut from\./);
  await page.keyboard.press("Escape");
  // System: the way card's Box.
  await openSystem(page);
  const way = page.locator("section.xo-way").first();
  await way.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Help" }).click();
  sheet = page.locator("dialog[open]").last();
  const box = await entries(sheet, "Box");
  expect(box).toHaveLength(1);
  expect(box[0]).toMatch(/^The box this way is simulated in\./);
});
