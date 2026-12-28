// Build and its Checks rows: passive radiators on the back (#1967), an infinite baffle's board (#1968), a cut list warning's title (#2008), inches in Build (#1970 line 8).
import { expect, test, type Page } from "@playwright/test";
import type { AppState, IbDesign, PrDesign } from "../src/state.ts";
import { buildView, openBuild, start } from "./nav.ts";

const state = () => import("../src/state.ts");
const open = async (page: Page, s: AppState) => {
  const { encodeState } = await state();
  await start(page, "/app/#" + encodeState(s));
  await openBuild(page);
};
const shot = async (page: Page, name: string, project: string) => {
  if (process.env.BATCH_SHOTS) await page.screenshot({ path: `${process.env.BATCH_SHOTS}/${name}-${project}.png` });
};

/** A 12″ driver and `count` PRs of ⌀ 235 mm asked for on `wall`. */
async function prBox(size: [number, number, number], count: number, wall: "front" | "back"): Promise<AppState> {
  const { DEFAULT_STATE } = await state();
  const base = DEFAULT_STATE.designs.find((d): d is PrDesign => d.kind === "pr")!;
  const pr: PrDesign = { ...base, count, vent: wall === "front" ? undefined : { wall }, extra: [], vb_l: 100 };
  return {
    ...DEFAULT_STATE,
    designs: [pr],
    ts: { ...DEFAULT_STATE.ts, sd_cm2: 514 },
    speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) },
    volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: size[0], height_cm: size[1], depth_cm: size[2], wall_mm: 18, driverCutout_mm: 282, prCutout_mm: 235, link: pr.id },
  };
}

test("two passive radiators on the back: their frames clear each other, and the cut list says the same places (#1967)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the drawing and the cut list are two screens there");
  await open(page, await prBox([48, 66, 45], 2, "back"));
  const prs = page.locator(".build-views svg circle.layout-pr");
  const back = page.locator(".build-views svg[aria-label*='ack'] circle.layout-pr");
  await expect(prs.first()).toBeVisible();
  await shot(page, "1", info.project.name);
  const at = await (await back.count() ? back : prs).evaluateAll((els) => els.map((e) => ["cx", "cy", "r"].map((k) => Number(e.getAttribute(k)))));
  const [a, b] = at.slice(-2) as [number[], number[]];
  expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeGreaterThanOrEqual(a[2]! + b[2]!);
  await expect(page.locator(".cut-table").filter({ hasText: "Back" }).last()).toContainText("centres 193 and 467 mm from the top");
});

test("passive radiators no wall carries: no centres off the panel, and the Side section's table names the back (#1967)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "one layout is enough");
  await open(page, await prBox([44.6, 50, 45], 4, "front"));
  await buildView(page, "Side");
  await expect(page.locator(".views-table").filter({ hasText: "PR 1" })).toBeVisible();
  await shot(page, "2", info.project.name);
  if (process.env.BATCH_SHOTS) await page.locator(".cut-table").filter({ hasText: "4× ⌀235 PR" }).last().screenshot({ path: `${process.env.BATCH_SHOTS}/2-cut-${info.project.name}.png` });
  await expect(page.locator(".views-table").filter({ hasText: "PR 1" })).toContainText("PR 1 · back");
  await expect(page.locator(".cut-table").filter({ hasText: "4× ⌀235 PR" }).last()).not.toContainText("−");
  await expect(page.locator(".cut-table").filter({ hasText: "4× ⌀235 PR" }).last()).not.toContainText(/from the left/);
});

test("an infinite baffle nobody has sized: the board carries a 12″ driver, and typing one side keeps the other (#1968)", async ({ page }, info) => {
  const { DEFAULT_STATE, newDesign } = await state();
  const ib = { ...(newDesign("ib", []) as IbDesign), id: "ib" };
  await open(page, { ...DEFAULT_STATE, designs: [ib], ts: { ...DEFAULT_STATE.ts, sd_cm2: 514 }, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 422 }, speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ib" } : w)) } });
  const field = (name: string) => page.locator("#panel-build").getByLabel(name, { exact: true });
  await expect(field("Width")).toBeVisible();
  if (info.project.name === "desktop") await expect(page.locator(".cut-table").filter({ hasText: "Mounting board" }).first()).toBeVisible();
  await shot(page, "4", info.project.name);
  await expect(field("Width")).toHaveValue("52");
  await expect(field("Height")).toHaveValue("52");
  await field("Width").fill("60");
  await expect(field("Height")).toHaveValue("52");
});

test("inches in Build: a way's place, the Side section's gap and Inside parts (#1970)", async ({ page }, info) => {
  const { DEFAULT_STATE } = await state();
  const s = await prBox([48, 66, 45], 2, "back");
  await open(page, { ...s, settings: { ...DEFAULT_STATE.settings, units: "imperial" }, volume: { ...s.volume, driverDisp_l: 0.9, prDisp_l: 0, bracing_pct: 0, other_l: 0 } });
  const panel = page.locator("#panel-build");
  await panel.locator("details.ui-section").first().locator("summary").click();
  await expect(panel.getByLabel("From left", { exact: true }).first()).toBeVisible();
  await shot(page, "6", info.project.name);
  await expect(panel.locator("details.ui-section > summary").filter({ hasText: "Inside parts" })).toContainText("−0.03 ft³");
  const left = panel.getByLabel("From left", { exact: true }).first();
  await left.fill("10.5");
  await expect(left).toHaveValue("10.5");
  await expect(left.locator("xpath=..")).toContainText("in");
  if (info.project.name === "phone") return;
  await expect(page.locator(".views-table").first()).toContainText("10.5 in");
  await expect(page.locator("svg.build-side text.build-drv-dim-clear").first()).toHaveText(/^\d+\.\d in$/);
});

test("a cut list warning's row in Checks ends at a whole phrase (#2008)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the same row in a sheet there");
  const { DEFAULT_STATE, newDesign } = await state();
  const bp = { ...newDesign("bandpass", []), id: "bp", name: "BP", order: "4", vb_l: 60, frontVb_l: 1 } as AppState["designs"][number];
  await open(page, { ...DEFAULT_STATE, designs: [bp], volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, driverCutout_mm: 282, link: "bp" }, speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "bp" } : w)) } });
  await page.getByRole("button", { name: /Checks/ }).locator("visible=true").first().click();
  const row = page.getByText(/^The front chamber has to be \d+ mm tall$/).locator("visible=true").first();
  await expect(page.getByText(/^The front chamber has to be/).locator("visible=true").first()).toBeVisible();
  await shot(page, "5", info.project.name);
  await expect(row).toBeVisible();
});
