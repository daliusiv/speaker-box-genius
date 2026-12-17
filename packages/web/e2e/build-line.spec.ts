import { expect, test, type Page } from "@playwright/test";
import { openBuild, buildView } from "./nav.ts";

/** The default transmission line (30 cm fold width) as the speaker's woofer box (#874). */
async function tl(page: Page) {
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign("line", []), id: "tl", fold: { width_cm: 30, folds: 2 } };
  let s = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "tl" } : w)) } };
  await page.goto("/app/#" + encodeState(s));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
}

test("transmission line: Build draws and cuts the folded line, not the calculator's box", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  await tl(page);
  await expect(page.getByRole("heading", { name: "Folded line" }).or(page.getByText("Folded line", { exact: true })).first()).toBeVisible();
  await expect(page.getByText("Outside size", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Net volume")).toHaveCount(0);
  await expect(page.locator(".build-views svg.build-front[aria-label*='folded line']")).toBeVisible();
  await buildView(page, "Side");
  await expect(page.locator(".build-views svg.build-side[aria-label*='folded line'] .build-panel").first()).toBeVisible();
  await expect(page.locator(".build-summary").first()).toContainText("Transmission line");
  await expect(page.locator(".build-summary").first()).toContainText("folded into");
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/tl-side-${info.project.name}.png` });
});

test("transmission line with a mid chamber: the chamber sits above the line, the cut list has its board", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const { setChamber } = await import("../src/cabinet.ts");
  const d = { ...newDesign("line", []), id: "tl", fold: { width_cm: 30, folds: 2 }, driverAt_cm: 20 };
  let s = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "tl" } : w)) } };
  const r = addWay(s, "mid", newWay({ designs: [{ ...newDesign("sealed", []), vb_l: 15 }] }));
  if (typeof r === "string") throw new Error(r);
  const c = setChamber(r.state, 1, 0, "shelf");
  if (typeof c === "string") throw new Error(c);
  await page.goto("/app/#" + encodeState(c));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
  await expect(page.locator(".build-views svg.build-front .build-divider")).toHaveCount(1);
  await expect(page.locator(".build-views svg.build-front .layout-driver")).toHaveCount(2);
  await buildView(page, "Side");
  await expect(page.locator(".build-views svg.build-side .build-chamber")).toHaveCount(1);
  await expect(page.locator(".cut-table").getByText(/Board under the mid chamber/).first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/tl-mid-${info.project.name}.png` });
});
