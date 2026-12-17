import { expect, test } from "@playwright/test";
import { openBuild, settled, start } from "./nav.ts";

// #901, #1065: PRs that don't fit beside the driver are cut, and heard, where Build puts them.
test("PRs that don't fit beside the driver: Boxes says where Build cuts them; Build's Wall shows it and keeps them there in one tap", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  type S = typeof DEFAULT_STATE;
  const designs = DEFAULT_STATE.designs.map((d) => (d.kind === "pr" ? { ...d, vb_l: 167, count: 2, extra: [], params: { ...d.params, sd_cm2: 829.6 } } : d));
  const pr = designs.find((d) => d.kind === "pr")!;
  let s: S = { ...DEFAULT_STATE, designs: designs as S["designs"] };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 53.6, height_cm: 67.1, depth_cm: 60.3, wall_mm: 18, driverCutout_mm: 356, prCutout_mm: 355.8, link: pr.id } };
  await start(page, "/app/#" + encodeState(s));
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  else await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();

  const card = page.locator("#panel-boxes .bx-card").filter({ hasText: /Passive radiator/ }).first();
  // The box in the speaker (#1065, D5): Position is where Build cuts the PRs, here on both sides (they don't fit beside the driver).
  if (!(await card.getByText("Placed in Build").isVisible())) await card.getByText(/^Passive radiators?$/).first().click();
  await expect(card.getByRole("button", { name: /^Both sides · \d+ cm farther ›$/ })).toBeVisible();
  await expect(card.getByText("Placed in Build")).toBeVisible();
  if (process.env.SHOTS) await card.screenshot({ path: `/tmp/shots/901-card-${info.project.name}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Build: Wall shows where they are, a Checks line says why; keeping them there clears it.
  await openBuild(page);
  await settled(page);
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Cabinet/ }).click();
  const row = page.locator("#panel-build .ui-card", { has: page.getByRole("heading", { name: "Ways", exact: true }) }).locator("details.ui-section").first();
  if ((await row.getAttribute("open")) === null) await row.locator("summary").click();
  await expect(row.getByRole("button", { name: "Wall: Both sides" })).toBeVisible();
  await expect(row).toContainText("2 passive radiators don't fit beside the driver");
  await row.getByRole("button", { name: "Keep them there" }).click();
  await expect(row).not.toContainText("don't fit beside the driver");
});
