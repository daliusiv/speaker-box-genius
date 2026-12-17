import { expect, test, type Page } from "@playwright/test";
import { openBuild, buildView } from "./nav.ts";

/** An H-frame open baffle as the speaker's woofer box (#874). */
async function ob(page: Page) {
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign("ob", []), id: "ob", frame: "h", depth_cm: 30 };
  let s = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ob" } : w)) } };
  await page.goto("/app/#" + encodeState(s));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
}

test("open baffle: Build draws the board and frame, cuts them, and a drag moves the open baffle's driver", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  // Drag, cut list and side view in one test: over 60 s on a busy runner (#891, #957), the open
  // baffle's diffraction model being the heaviest simulation in the app.
  test.setTimeout(240_000);
  await ob(page);
  await expect(page.getByRole("img", { name: /^Open baffle \d+ × \d+ cm$/ }).first()).toBeVisible();
  await expect(page.getByRole("radio", { name: "H" })).toBeChecked();
  const front = page.locator(".build-views svg.build-front");
  await expect(front.locator(".build-ob-wall")).toHaveCount(2);
  const drv = front.locator(".layout-driver").first();
  const before = Number(await drv.getAttribute("cy"));
  // Locked: a drag doesn't move it, and the board isn't outlined.
  await expect(front).not.toHaveClass(/editing/);
  await page.getByRole("switch", { name: "Move drivers" }).click();
  await expect(front).toHaveClass(/editing/);
  await expect(page.getByText(/^Moving drivers:/)).toBeVisible();
  const box = (await drv.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 5 });
  await page.mouse.up();
  // The drag re-simulates the open baffle: give a busy runner time to redraw (#957).
  await expect.poll(async () => Number(await drv.getAttribute("cy")), { timeout: 30_000 }).toBeLessThan(before - 3);
  await expect(page.locator(".cut-table").first()).toContainText("Side walls");
  await buildView(page, "Side");
  await expect(page.locator(".build-views svg.build-side .build-ob-side")).toHaveCount(1);
  await expect(page.locator(".build-views svg.build-side .build-drv").first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/ob-${info.project.name}.png`, fullPage: true });
});

test("open baffle two-way: both drivers on the board, both cut", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  test.setTimeout(240_000); // open baffle simulations: up to ~1.6 min on the slower self-hosted runners (#957)
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const d = { ...newDesign("ob", []), id: "ob", frame: "u", depth_cm: 25 };
  let s = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ob" } : w)) } };
  const r = addWay(s, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  if (typeof r === "string") throw new Error(r);
  await page.goto("/app/#" + encodeState(r.state));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
  await expect(page.locator(".build-views svg.build-front .layout-driver")).toHaveCount(2);
  // The board's Cutouts cell (#997): both drivers, with where to mark them.
  await expect(page.locator(".cut-table .cut-hole")).toHaveCount(2);
  await expect(page.locator(".cut-table .cut-holes").first()).toContainText("tweeter");
  await buildView(page, "Side");
  await expect(page.locator(".build-views svg.build-side .build-drv")).toHaveCount(2);
});

test("open baffle: a driver off the board is a Checks issue", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  test.setTimeout(240_000); // open baffle simulations: up to ~1.6 min on the slower self-hosted runners (#957)
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign("ob", []), id: "ob", frame: "flat", x_cm: 3 };
  let s = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ob" } : w)) } };
  await page.goto("/app/#" + encodeState(s));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
  await page.getByRole("button", { name: /Checks/ }).first().click();
  await expect(page.getByText(/off the (front|baffle|board)|runs off/i).first()).toBeVisible();
});
