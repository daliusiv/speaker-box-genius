import { expect, test, type Page } from "@playwright/test";
import { openBuild, buildView } from "./nav.ts";

/** The default PR design as the speaker's box: in a 35 × 70 × 39 cm cabinet the PR fits on the front below the driver; in the 35 × 43 × 39 cm one it goes on the back. */
async function prBox(page: Page, height_cm: number) {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const designs = DEFAULT_STATE.designs.map((d) => (d.kind === "pr" ? { ...d, count: 1, extra: [] } : d));
  const pr = designs.find((d) => d.kind === "pr")!;
  let s = { ...DEFAULT_STATE, designs } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 35, height_cm, depth_cm: 39, wall_mm: 18, link: pr.id } };
  await page.goto("/app/#" + encodeState(s));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
}

for (const [at, height] of [["front", 70], ["back", 43]] as const) {
  test(`PR box (${at}): the front and the side draw the passive radiator`, async ({ page }, info) => {
    test.skip(info.project.name === "phone");
    await prBox(page, height);
    await expect(page.locator(`svg.build-front .layout-pr${at === "back" ? ".layout-behind" : ":not(.layout-behind)"}`).first()).toBeVisible();
    await buildView(page, "Side");
    await expect(page.locator("svg.build-side .build-pr").locator("visible=true").first()).toBeVisible();
    await expect(page.locator(".views-table").locator("visible=true").first()).toBeVisible();
    await page.locator("svg.build-side").locator("visible=true").first().screenshot({ path: info.outputPath("side.png") });
    await buildView(page, "Front");
    await page.locator("svg.build-front").locator("visible=true").first().screenshot({ path: info.outputPath("front.png") });
  });
}
