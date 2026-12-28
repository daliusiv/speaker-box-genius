import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { buildView, openBuild, start } from "./nav.ts";

type State = import("../src/state.ts").AppState;

async function fixture(name: string): Promise<State> {
  const { decodeState } = await import("../src/state.ts");
  return decodeState("#s=" + Buffer.from(readFileSync(new URL(`../test/fixtures/${name}.json`, import.meta.url), "utf8")).toString("base64url"))!;
}

async function typed(s: State, patch: Partial<State["volume"]>): Promise<State> {
  const { cabinetStep } = await import("../src/cabinet.ts");
  const { setSolve } = await import("../src/speaker.ts");
  const c = cabinetStep(s);
  return cabinetStep(setSolve({ ...c, volume: { ...c.volume, ...patch } }, "none"));
}

async function open(page: Page, s: State) {
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(s));
  await openBuild(page);
  const views = page.locator(".phone-tabs").getByRole("tab", { name: /Views/ });
  if (await views.isVisible()) await views.click();
}

/** #1818: a multi-way's passive radiators go in the front: the Side table and the notes say so, not where the box alone would put them. */
test("Build › Views: a multi-way's passive radiators are named on the front, as the cut list has them (#1818)", async ({ page }) => {
  const { boxCutOf } = await import("../src/preview3d.ts");
  const s = await typed(await fixture("cabinet-d5pr"), { width_cm: 28 });
  // The box alone would put them one on each side.
  expect(boxCutOf(s)?.moved?.[0]?.placed).toBe("sides");
  await open(page, s);
  await buildView(page, "Side");
  const row = page.locator(".build-views table.views-table th.views-way", { hasText: /^P1/ }).locator("visible=true");
  await expect(row).toHaveText(/PR 1 · front/);
  await expect(page.locator(".build-views")).not.toContainText("one on each side");
});

/** #1821: on a phone a warning under the drawing that takes two lines keeps its marker beside it. */
test("Build › Views, phone: a two-line warning keeps its marker to the left of its text (#1821)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the warning fits on one line on a desktop");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const { newDesign } = await import("../src/state.ts");
  const pr = DEFAULT_STATE.designs.find((x) => x.kind === "pr")!;
  const r = addWay({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: pr.id } }, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  if (typeof r === "string") throw new Error(r);
  // 20 cm wide: the woofer's cutout needs more. Its title takes two lines on a small phone (at 390 px it fits on one since #2008).
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, await typed(r.state, { width_cm: 20 }));
  const line = page.locator(".build-views-body > .ck-inline").filter({ hasText: "driver cutout needs" }).first();
  await expect(line).toBeVisible();
  const mark = (await line.locator(".ck-mark").boundingBox())!;
  const text = (await line.locator(".ck-inline-text").boundingBox())!;
  expect(text.height).toBeGreaterThan(mark.height * 1.5);
  expect(text.x).toBeGreaterThan(mark.x + mark.width - 1);
  expect(text.y).toBeLessThan(mark.y + mark.height);
});

/** #1846: the divider that closes off room no box needs is drawn on the front and in the side section, as the cut list has it. */
test("Build › Views: the divider that closes off spare room is drawn on the front and in the side section (#1846)", async ({ page }) => {
  const { cabinetPlan } = await import("../src/sections.ts");
  const s = await typed(await fixture("cabinet-d5"), { depth_cm: 60 });
  expect(cabinetPlan(s)!.spare_cm).toBeGreaterThan(5);
  await open(page, s);
  await buildView(page, "Front");
  // A line has no height, so it never counts as visible: the drawing it is in does.
  const front = page.locator(".build-views svg.build-front").locator("visible=true");
  await expect(front.locator("line.build-divider")).toHaveCount(1);
  await expect(front.locator("line.build-divider title")).toHaveText("Divider: closes the room no box needs");
  await buildView(page, "Side");
  // The divider and, under it, the closed room, as a typed space below is drawn.
  await expect(page.locator(".build-views svg.build-side rect.build-space").locator("visible=true")).toHaveCount(1);
});
