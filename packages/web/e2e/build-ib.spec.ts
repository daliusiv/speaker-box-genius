import { expect, test } from "@playwright/test";
import { openBuild, buildView } from "./nav.ts";

test("infinite baffle: Build draws the mounting board in the wall and cuts one board", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign("ib", []), id: "ib", rear: "space" };
  let s = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ib" } : w)) } };
  await page.goto("/app/#" + encodeState(s));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
  await expect(page.getByRole("heading", { name: "Mounting board" }).first()).toBeVisible();
  await expect(page.locator(".build-views svg.build-front[aria-label*='in the wall']")).toBeVisible();
  await expect(page.locator(".cut-table").first()).toContainText("Mounting board");
  await buildView(page, "Side");
  await expect(page.locator(".build-views svg.build-side .build-space")).toHaveCount(1);
  await expect(page.locator(".build-views svg.build-side text")).toHaveText("sealed space behind");
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/ib-${info.project.name}.png` });
});
