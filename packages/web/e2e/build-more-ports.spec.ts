import { expect, test, type Page } from "@playwright/test";
import { buildView, openBuild, start } from "./nav.ts";
import { build, type WaySpec } from "../test/cabinetCases.ts";

/** Build with a port in a higher way's box, and the cut list's sheet drawing (#1793, #1802, #1803, #1804). */
type State = import("../src/state.ts").AppState;
type Vented = import("../src/state.ts").VentedDesign;

/** A three-way: subwoofer and woofer as given, a dome; `sub` / `woofer` change their ported boxes. */
async function speaker(ways: [WaySpec, WaySpec], patch: { sub?: Partial<Vented>; woofer?: Partial<Vented> } = {}): Promise<State> {
  const { canonical, setWayDesign, speakerDesign, viewOf } = await import("../src/speaker.ts");
  let s = canonical(build({ name: "more ports", ways: [...ways, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  for (const [i, p] of [[0, patch.sub], [1, patch.woofer]] as const) {
    if (p) s = setWayDesign(s, i, speakerDesign(viewOf(s, i), s.speaker.ways[i]!.inSpeaker)!.id, p);
  }
  return s;
}

const SUB: WaySpec = { role: "subwoofer", box: "ported" };
const WOOFER: WaySpec = { role: "woofer", box: "ported", wall: "back" };

async function open(page: Page, s: State) {
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(s));
  await openBuild(page);
}

/** Views and the cut list: on a phone each its own tab. */
async function show(page: Page, what: "Views" | "Cut list") {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: new RegExp(what) });
  if (await tab.isVisible()) await tab.click();
  await expect(page.locator(what === "Views" ? ".build-views .ui-card" : ".build-sheet")).toBeVisible();
}

test("Side section: two ported ways' ports are each drawn at their own length", async ({ page }) => {
  await open(page, await speaker([SUB, WOOFER], { sub: { shape: "round", bend: undefined, length_cm: 24 } as Partial<Vented>, woofer: { shape: "round", bend: undefined, length_cm: 12 } as Partial<Vented> }));
  await show(page, "Views");
  await buildView(page, "Side");
  const ports = page.locator(".build-views svg.build-side .build-port");
  await expect(ports).toHaveCount(2);
  const drawn = await ports.evaluateAll((els) => els.map((e) => [Number(e.getAttribute("width")), e.querySelector("title")!.textContent!] as const));
  expect(drawn.map((x) => x[0]).sort((a, b) => a - b)).toEqual([12, 24]);
  for (const [w, title] of drawn) expect(title).toMatch(new RegExp(`^Port ${w} cm, from the (front|back)$`));
});

test("Only a higher way is ported: the Back face is offered and shows its port, the Side section draws it", async ({ page }, info) => {
  await open(page, await speaker([{ role: "subwoofer", box: "sealed" }, WOOFER], { woofer: { shape: "round", bend: undefined, length_cm: 12 } as Partial<Vented> }));
  await show(page, "Views");
  if (info.project.name === "phone") await buildView(page, "Front");
  // The higher way's port isn't dragged: the switch keeps its name.
  await expect(page.locator(".build-views").getByRole("switch", { name: "Move drivers", exact: true })).toBeVisible();
  if (info.project.name === "phone") await page.locator(".build-views").getByRole("radio", { name: "Back" }).click();
  else await page.getByRole("radiogroup", { name: "Face" }).getByRole("radio", { name: "Back" }).click();
  await expect(page.locator(".build-views svg.build-front .layout-port")).toHaveCount(1);
  await buildView(page, "Side");
  await expect(page.locator(".build-views svg.build-side .build-port")).toHaveCount(1);
});

test("Assembly: a pair's bent port counts its tubes and elbows for both speakers; a port of length 0 has no line", async ({ page }) => {
  const pair = (s: State): State => ({ ...s, build: { ...s.build, speakers: 2 } });
  const bent = { shape: "round", count: 1, diameter_cm: 5, length_cm: 35, bend: 1 } as Partial<Vented>;
  await open(page, pair(await speaker([{ ...SUB }, WOOFER], { woofer: bent })));
  await show(page, "Cut list");
  const line = page.locator(".build-sheet li", { hasText: "two lengths" });
  await expect(line).toContainText(/2 × port tube in two lengths/);
  await expect(line).toContainText(/2 × 90° elbow/);

  await open(page, await speaker([SUB, WOOFER], { woofer: { shape: "round", bend: undefined, length_cm: 0 } as Partial<Vented> }));
  await show(page, "Cut list");
  await expect(page.locator(".build-sheet li", { hasText: "port tube" })).toHaveCount(1);
  await expect(page.locator(".build-sheet li", { hasText: /cut to 0/ })).toHaveCount(0);
});

test("Cut list: on a tall sheet at its height limit every part has its name", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "a phone's drawing is never that tall");
  // A small one-way box: its sides and lids are too narrow for a 12 px name at that scale.
  const { DEFAULT_STATE } = await import("../src/state.ts");
  await open(page, { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "box", link: "none", width_cm: 18, height_cm: 28, depth_cm: 16, wall_mm: 18, sheetW_mm: 1220, sheetH_mm: 2440 } });
  await show(page, "Cut list");
  const svg = page.locator(".build-sheets svg.sheet-svg").first();
  await expect.poll(async () => Math.round((await svg.boundingBox())!.height)).toBe(560);
  const pieces = await svg.locator(".sheet-piece").count();
  expect(pieces).toBeGreaterThan(2);
  await expect(svg.locator(".sheet-label")).toHaveCount(pieces);
  // Each inside its piece, and none bigger than 12 px.
  const over = await svg.locator("g").evaluateAll((gs) =>
    gs.flatMap((g) => {
      const t = g.querySelector("text"), r = g.querySelector("rect.sheet-piece");
      if (!t || !r) return [];
      const a = t.getBoundingClientRect(), b = r.getBoundingClientRect();
      return a.width > b.width + 1 || a.height > b.height + 2 ? [t.textContent] : [];
    }),
  );
  expect(over).toEqual([]);
});

test("Save & Export with Build closed: the cut list PDF's sheet drawing has its part names", async ({ page }) => {
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(await speaker([SUB, WOOFER])));
  await expect(page.locator(".build-sheet")).toBeHidden();
  const pdf = page.waitForEvent("download");
  await page.locator("header").getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: /Save & Export/ }).click();
  const d = page.locator("dialog[open]").last();
  await d.getByRole("radio", { name: /^Cut list/ }).click();
  await d.locator(".ui-sheet-foot .ui-button").first().click();
  await pdf;
  expect(await page.locator("#print-root .sheet-svg .sheet-label").count()).toBeGreaterThan(3);
});
