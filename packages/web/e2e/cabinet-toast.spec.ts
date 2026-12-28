import { expect, test, type Page } from "@playwright/test";
import { openBuild, openSystem, settled, start, pickView, openAddWaySheet, viewCount } from "./nav.ts";

// The one cabinet's toasts (#1052 D9): an edit outside Build that moves the worked-out side says so.

type State = import("../src/state.ts").AppState;

/** The demo woofer and a tweeter with no box: the woofer's sealed box at `vb` L (its ported box at `ported` L). */
async function twoWay(vb: number, ported?: number): Promise<State> {
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const { cabinetStep } = await import("../src/cabinet.ts");
  const s = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((d) => (d.kind === "sealed" ? { ...d, vb_l: vb } : d.kind === "vented" && ported ? { ...d, vb_l: ported } : d)) } as State;
  const r = addWay(s, "tweeter", newWay({ designs: [] }));
  if (typeof r === "string") throw new Error(r);
  // Joined to the one cabinet already, as a project saved now (no "now built in the one cabinet" note).
  return cabinetStep(r.state);
}

/** Open a project from a link, as a pasted one: the app says so, and no cabinet toast. */
async function openLink(page: Page, s: State) {
  const { encodeState } = await import("../src/state.ts");
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  await page.evaluate((h) => (location.hash = h), "#" + encodeState(s));
  await expect(page.locator(".toast")).toContainText("Opened the design from the link.");
  await page.waitForTimeout(500);
  await expect(page.locator(".toast")).not.toContainText("Cabinet");
}

test("Opening another project doesn't toast its cabinet depth against the last one's; an edit still does, with Undo (#1121)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  // Two projects' cabinets are worked out: over 20 s on a busy runner.
  test.slow();
  const { encodeState } = await import("../src/state.ts");
  const a = await twoWay(20);
  const open = (s: State) => openLink(page, s);
  await start(page, "/app/#" + encodeState(await twoWay(40)));
  // Project A from a link (another depth): opened, not an edit.
  await open(a);
  // An edit inside the project: another box in the speaker, from the Boxes tab, moves the depth and says so.
  await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
  await page.locator('#panel-boxes .bx-card[data-kind="vented"]').getByRole("button", { name: "Use this box in the speaker" }).click();
  const depth = page.locator(".toast").filter({ hasText: /Cabinet depth [\d.]+ → [\d.]+ cm\./ });
  await expect(depth).toBeVisible();
  await expect(depth.getByRole("button", { name: "Undo" })).toBeVisible();

  // Project A again, its sealed box in the speaker (another depth than the edit made): no toast.
  await open(a);
});

test("Undo and Redo of a change that moved the cabinet's depth show no cabinet toast; an edit still does (#1666)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState, decodeStateAny } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(await twoWay(40)));
  const openAs = async () => (await decodeStateAny(new URL(page.url()).hash))?.volume.depth_cm;
  await openLink(page, await twoWay(20));
  await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
  const use = page.locator('#panel-boxes .bx-card[data-kind="vented"]').getByRole("button", { name: "Use this box in the speaker" });
  const toast = page.locator(".toast").filter({ hasText: /Cabinet depth [\d.]+ → [\d.]+ cm\./ });
  const before = await openAs();
  await use.click();
  await expect(toast).toBeVisible();
  await expect.poll(openAs).not.toBe(before);
  const after = await openAs();

  // The toast's own Undo: the depth goes back, and nothing offers a second Undo.
  await page.waitForTimeout(450);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect.poll(openAs).toBe(before);
  await page.waitForTimeout(500);
  await expect(page.locator(".toast").filter({ hasText: "Cabinet" })).toHaveCount(0);
  // Redo moves it again, without a toast either.
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(openAs).toBe(after);
  await page.waitForTimeout(500);
  await expect(page.locator(".toast").filter({ hasText: "Cabinet" })).toHaveCount(0);

  // Undone by key, then the same edit made again: an edit, so it says so.
  await page.keyboard.press("Control+z");
  await expect.poll(openAs).toBe(before);
  await use.click();
  await expect(toast).toBeVisible();
});

test("A space bigger than its box: the depth toast's Show opens it in Checks; Build › Ways counts it and marks the way (#1120)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(await twoWay(40)));
  // The ported box at 12 L: its 21.5 cm port holds the depth, so the woofer's space comes out bigger than 12 L.
  await openLink(page, await twoWay(40, 12));
  await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
  await page.locator('#panel-boxes .bx-card[data-kind="vented"]').getByRole("button", { name: "Use this box in the speaker" }).click();
  const toast = page.locator(".toast").filter({ hasText: /^Cabinet depth [\d.]+ → [\d.]+ cm\./ });
  await expect(toast.getByRole("button", { name: "Show" })).toBeVisible();
  await expect(toast.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.waitForTimeout(450);
  await toast.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("complementary", { name: "Checks" })).toContainText(/[\d.]+ L more than the woofer's box/);

  await page.keyboard.press("Escape");
  await openBuild(page);
  const ways = page.locator("#panel-build .ui-card", { has: page.getByRole("heading", { name: "Ways", exact: true }) });
  await expect(ways.getByText(/^1 box · /)).toHaveText("1 box · 1 to check");
  const woofer = ways.locator("details.ui-section").filter({ has: page.locator("summary", { hasText: "Woofer" }) });
  // The row's Checks marker for it.
  const mark = woofer.locator(".ui-section-mark .ck-mark");
  await expect(mark).toHaveAttribute("aria-label", /more than the woofer's box: show in Checks$/);
  // Drawn on the closed row, and its click opens Checks without opening the row.
  await expect(mark).toBeVisible();
  await mark.click();
  await expect(page.getByRole("complementary", { name: "Checks" })).toBeVisible();
  await expect(woofer).not.toHaveAttribute("open", "");
});

/** The 5 Dec session's 2-way as saved before #1132: the 8" woofer ported in the speaker, a 4" mid in the cabinet, the 1-way box's 42.8 cm front kept. */
async function wooferAndMid(): Promise<State> {
  const { readFileSync } = await import("node:fs");
  const { driverFromRecord } = await import("../src/library.ts");
  const { withDriver } = await import("../src/assistant.ts");
  const { sizeForNewDriver } = await import("../src/quickStart.ts");
  const { newWayFields } = await import("../src/newWayFields.ts");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const { addWay, setRole, setWayXo } = await import("../src/speaker.ts");
  const { cabinetStep } = await import("../src/cabinet.ts");
  const driver = (f: string) => driverFromRecord(`sb-acoustics/${f}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${f}.json`, import.meta.url), "utf8")));
  const s = setRole(sizeForNewDriver(withDriver(DEFAULT_STATE, driver("sb23nrxs45-8")), null).state, 0, "woofer");
  if (typeof s === "string") throw new Error(s);
  const one = cabinetStep(setWayXo(s, 0, { inSpeaker: s.designs.find((d) => d.kind === "vented")!.id }));
  const r = addWay(one, "mid", newWayFields(one, driver("sb12nrx25-8"), "sealed", 1));
  if (typeof r === "string") throw new Error(r);
  return cabinetStep(r.state);
}

/** The tests run without the built database (CI's UI job): serve the tweeter's index row and brand file, as the bundle would (no curves). */
async function serveTweeter(page: Page) {
  const { readFileSync } = await import("node:fs");
  const id = "sb-acoustics/sb26adc-c000-4";
  const { traced: _t, files: _f, ...rec } = JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"));
  const row = { id, brand: rec.brand, model: rec.model, type: rec.type, ohms: rec.nominal_ohms, size_in: rec.size_in, fs: rec.ts.fs, sd_cm2: rec.ts.sd_cm2 };
  const index = { generated: "test", brands: {}, drivers: [row], filesOnly: [], passiveRadiators: [] };
  await page.context().route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.context().route("**/db/sb-acoustics.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ drivers: { [id]: rec }, passiveRadiators: {} }) }));
}

test("Add a way grows a front too small for the drivers: the toast names the height and the depth, one Undo takes both back (#1132)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState } = await import("../src/state.ts");
  const two = await wooferAndMid();
  // Box › Outside size's line, to the centimetre.
  const size = (s: State) => `${Math.round(s.volume.width_cm)} × ${Math.round(s.volume.height_cm)} × ${Math.round(s.volume.depth_cm)} cm`;
  await serveTweeter(page);
  await start(page, "/app/#" + encodeState(two));
  // Opened from before: not resized.
  await openBuild(page);
  const outside = page.locator("#panel-build").getByText(/^[\d.]+ × [\d.]+ × [\d.]+ cm/).first();
  await expect(outside).toContainText(size(two));
  await pickView(page, "Woofer");
  await settled(page);

  await openAddWaySheet(page);
  const sheet = page.locator("dialog.add-way");
  await sheet.getByRole("group", { name: "What it does" }).getByRole("radio", { name: /^Tweeter/ }).check();
  await sheet.getByRole("button", { name: "Next" }).click();
  await sheet.getByRole("button", { name: "Choose a tweeter" }).click();
  const picker = page.locator("dialog[open]").last();
  await picker.getByRole("searchbox", { name: "Search" }).fill("SB26ADC-C000-4");
  const row = picker.locator("tbody tr", { hasText: "SB26ADC-C000-4" });
  await expect(row).toHaveCount(1);
  // Past the list's tap guard (a tap as the rows appear doesn't pick).
  await page.waitForTimeout(500);
  await row.click();
  await sheet.getByRole("group", { name: "Box for this way" }).getByRole("radio", { name: /No box/ }).check();
  await sheet.getByRole("button", { name: "Add tweeter" }).click();

  const toast = page.locator(".toast").filter({ hasText: new RegExp(`^Cabinet height ${two.volume.height_cm} → [\\d.]+ cm, depth ${two.volume.depth_cm} → [\\d.]+ cm\\.`) });
  await expect(toast).toBeVisible();
  await page.waitForTimeout(450);
  await toast.getByRole("button", { name: "Undo" }).click();
  // One undo: the tweeter and the front's height go back together.
  await expect.poll(() => viewCount(page, /Tweeter/)).toBe(0);
  await openBuild(page);
  await expect(outside).toContainText(size(two));
});

test("Driver › Number of drivers grows a front too small for them, as Add a way does: one Undo takes both back (#1974)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState, decodeStateAny } = await import("../src/state.ts");
  const two = await wooferAndMid();
  const now = async () => {
    const s = await decodeStateAny(new URL(page.url()).hash);
    return s && { drivers: s.drivers, height: s.volume.height_cm };
  };
  await start(page, "/app/#" + encodeState(two));
  await pickView(page, "Woofer");
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  await page.getByRole("button", { name: "More: Number of drivers" }).locator("visible=true").first().click();

  const toast = page.locator(".toast").filter({ hasText: new RegExp(`^Cabinet height ${two.volume.height_cm} → [\\d.]+ cm`) });
  await expect(toast).toBeVisible();
  // The second 8" woofer needs its own height, not a rounding.
  await expect.poll(async () => { const s = await now(); return s?.drivers === 2 && s.height > two.volume.height_cm + 10; }).toBe(true);
  await page.waitForTimeout(450);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect.poll(now).toEqual({ drivers: 1, height: two.volume.height_cm });
});

test("Add a way to a cylinder: built as a box, its toast stays (no cabinet toast over it), one Undo takes the way back (#1493)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState, DEFAULT_STATE } = await import("../src/state.ts");
  const { reshape } = await import("../src/cabinetLimits.ts");
  const one = { ...DEFAULT_STATE, volume: reshape(DEFAULT_STATE, "cylinder") } as State;
  await serveTweeter(page);
  await start(page, "/app/#" + encodeState(one));
  await pickView(page, "Woofer");
  await settled(page);

  await openAddWaySheet(page);
  const sheet = page.locator("dialog.add-way");
  await sheet.getByRole("group", { name: "What it does" }).getByRole("radio", { name: /^Tweeter/ }).check();
  await sheet.getByRole("button", { name: "Next" }).click();
  await sheet.getByRole("button", { name: "Choose a tweeter" }).click();
  const picker = page.locator("dialog[open]").last();
  await picker.getByRole("searchbox", { name: "Search" }).fill("SB26ADC-C000-4");
  const row = picker.locator("tbody tr", { hasText: "SB26ADC-C000-4" });
  await expect(row).toHaveCount(1);
  await page.waitForTimeout(500);
  await row.click();
  await sheet.getByRole("group", { name: "Box for this way" }).getByRole("radio", { name: /No box/ }).check();
  await sheet.getByRole("button", { name: "Add tweeter" }).click();

  const toast = page.locator(".toast").filter({ hasText: "Built as a box: multi-way speakers are built as boxes." });
  await expect(toast).toBeVisible();
  // Still there after the cabinet step has run: no "Cabinet …" toast replaced it.
  await page.waitForTimeout(800);
  await expect(toast).toBeVisible();
  await expect(page.locator(".toast")).not.toContainText("Cabinet");
  // The address follows the project a moment later: built as a box first, so the check after Undo means something.
  const { decodeStateAny } = await import("../src/state.ts");
  const shape = async () => (await decodeStateAny(new URL(page.url()).hash))?.volume.shape;
  await expect.poll(shape).toBe("box");
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => viewCount(page, /Tweeter/)).toBe(0);
  // The same Undo puts the cylinder back, not only the way.
  await expect.poll(shape).toBe("cylinder");
});

const THREE = ["jensen/c12d-4ohm", "dayton-audio/sd215a-88", "sb-acoustics/tw29rn-8"] as const;

/** A 3-way saved before the datasheets' frames gave the drivers' places, whose depth those places would change; `frames`: saved since, at the depth they give. */
async function savedThreeWay(frames = false): Promise<State> {
  const { readFileSync } = await import("node:fs");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const { addWayStep } = await import("../src/addWayStep.ts");
  const { withDriver } = await import("../src/assistant.ts");
  const { cabinetStep } = await import("../src/cabinet.ts");
  const { rememberMechanics } = await import("../src/driverMechanics.ts");
  const { driverFromRecord } = await import("../src/library.ts");
  const { newWayFields } = await import("../src/newWayFields.ts");
  const { setRole } = await import("../src/speaker.ts");
  const load = (id: string) => {
    const rec = JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"));
    rememberMechanics(id, { physical: rec.physical });
    const d = driverFromRecord(id, rec);
    return frames ? d : { ...d, frame_mm: undefined };
  };
  const own = withDriver(DEFAULT_STATE, load(THREE[0]));
  let s = cabinetStep(setRole({ ...own, ...newWayFields(own, load(THREE[0]), "sealed", 1) }, 0, "subwoofer") as State);
  for (const [role, id, box] of [["midbass", THREE[1], "sealed"], ["tweeter", THREE[2], "none"]] as const) {
    const r = addWayStep(s, { role, id, box, drivers: 1 } as Parameters<typeof addWayStep>[1], load(id));
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(r.least?.state ?? r.state);
  }
  return s;
}

/** The same speaker with every side typed: its size stays whatever the places, so its drivers move to their frames' places. */
async function typedThreeWay(s: State): Promise<State> {
  const { cabinetStep } = await import("../src/cabinet.ts");
  return cabinetStep({ ...s, volume: { ...s.volume, width_cm: s.volume.width_cm + 12 }, speaker: { ...s.speaker, cabinet: { ...s.speaker.cabinet!, solve: "none" } } });
}

/**
 * The three drivers' brand files, served as the bundle would (no curves): the tests run without the built database.
 * They wait until the function given back is called; it returns when all three have been read.
 */
async function holdBrandFiles(page: Page): Promise<() => Promise<void>> {
  const { readFileSync } = await import("node:fs");
  let letGo = () => {};
  const gate = new Promise<void>((done) => (letGo = done));
  const served = new Set<string>();
  for (const id of THREE) {
    const { traced: _t, files: _f, ...rec } = JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"));
    await page.route(`**/db/${id.split("/")[0]}.json*`, async (route) => {
      await gate;
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ drivers: { [id]: rec }, passiveRadiators: {} }) });
      served.add(id);
    });
  }
  return async () => {
    letGo();
    await expect.poll(() => served.size).toBe(THREE.length);
  };
}

test("A saved cabinet keeps its size when its drivers' sizes arrive after an edit, and after that edit's Undo (#1975)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState, decodeStateAny } = await import("../src/state.ts");
  const saved = await savedThreeWay();
  const now = async () => {
    const s = await decodeStateAny(new URL(page.url()).hash);
    return { power: s?.power, depth: s?.volume.depth_cm };
  };
  const letGo = await holdBrandFiles(page);
  await start(page, "/app/#" + encodeState(saved));
  const drive = page.getByRole("textbox", { name: "Drive (W)" });
  await drive.fill("7");
  await drive.press("Enter");
  await expect.poll(async () => (await now()).power).toBe(7);
  await letGo();
  await expect.poll(async () => (await now()).depth).toBe(saved.volume.depth_cm);
  await page.waitForTimeout(1500);
  expect(await now()).toEqual({ power: 7, depth: saved.volume.depth_cm });
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await now()).power).toBe(saved.power);
  await page.waitForTimeout(1500);
  expect((await now()).depth).toBe(saved.volume.depth_cm);
  await page.locator(".undo-redo").getByRole("button", { name: "Redo" }).click();
  await expect.poll(async () => (await now()).power).toBe(7);
  await page.waitForTimeout(1000);
  expect((await now()).depth).toBe(saved.volume.depth_cm);
});

test("A project opened over another with the same drivers, before their sizes arrive: Undo brings the first back at its own size (#1975)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  test.slow();
  const { encodeState, decodeStateAny } = await import("../src/state.ts");
  const first = await savedThreeWay();
  const second = await typedThreeWay(first);
  const size = async () => {
    const v = (await decodeStateAny(new URL(page.url()).hash))?.volume;
    return [v?.width_cm, v?.depth_cm];
  };
  const letGo = await holdBrandFiles(page);
  await start(page, "/app/#" + encodeState(first));
  await page.evaluate((h) => (location.hash = h), "#" + encodeState(second));
  await expect.poll(async () => (await size())[0]).toBe(second.volume.width_cm);
  await letGo();
  await expect.poll(size).toEqual([second.volume.width_cm, second.volume.depth_cm]);
  await page.waitForTimeout(1500);
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await size())[0]).toBe(first.volume.width_cm);
  await page.waitForTimeout(1500);
  expect(await size()).toEqual([first.volume.width_cm, first.volume.depth_cm]);
});

for (const [what, project] of [
  ["move the drivers", async () => typedThreeWay(await savedThreeWay())],
  ["give the cabinet its saved depth back", () => savedThreeWay(true)],
] as const) {
  test(`Build crossover pressed before the drivers' sizes arrive still builds when they ${what} (#1975)`, async ({ page }, info) => {
    test.skip(info.project.name === "phone", "same on a phone: desktop only");
    test.slow();
    const { encodeState, decodeStateAny } = await import("../src/state.ts");
    const now = async () => decodeStateAny(new URL(page.url()).hash);
    const saved = await project();
    const letGo = await holdBrandFiles(page);
    await start(page, "/app/#" + encodeState(saved));
    await openSystem(page);
    await page.getByRole("button", { name: "Build crossover" }).click();
    await expect(page.getByRole("button", { name: /^Stop/ })).toBeVisible();
    await letGo();
    await expect(page.locator(".toast")).toContainText("Crossover built", { timeout: 60_000 });
    await expect.poll(async () => (await now())?.speaker.ways.every((w) => w.network.length > 0)).toBe(true);
    expect((await now())?.volume.depth_cm).toBe(saved.volume.depth_cm);
  });
}
