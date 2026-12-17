import { expect, test, type Page } from "@playwright/test";
import { start } from "./nav.ts";

// Chart editor on a phone: a handle drag must not turn into a page scroll, and a touch drag moves
// the handle by a third of the finger's movement instead of jumping under the fingertip.

/** A one-finger drag with real touch events (CDP), in steps. */
async function touchDrag(page: Page, x: number, y: number, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const at = (t: number) => [{ x: x + dx * t, y: y + dy * t }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i / 10) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("chart editor: a touch drag on a handle moves it by a third of the finger's movement and doesn't scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "touch only");
  await start(page);
  const chart = page.locator("figure.chart").first();
  await chart.locator(".chart-edit").click();
  await expect(chart).toHaveClass(/editing/);
  // The plot takes the gesture itself in edit mode.
  await expect(chart.locator("svg[role=img]")).toHaveCSS("touch-action", "none");

  // A box's tuning handle (it moves along the frequency axis only): the one drawn last (on top).
  const id = await chart.locator('[data-handle^="fb-"]').last().getAttribute("data-handle");
  const handle = chart.locator(`[data-handle="${id}"] .handle-hit`);
  const box = (await handle.boundingBox())!;
  const x0 = box.x + box.width / 2;
  const y0 = box.y + box.height / 2;
  const scrollBefore = await page.evaluate(() => scrollY);

  // Move mostly up: before the fix the page scrolled and the browser cancelled the drag.
  await touchDrag(page, x0, y0, 60, -80);
  await expect(chart.locator(`[data-handle="${id}"]`)).toHaveClass(/selected/);
  expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);

  // A third of the finger's 60 px, not all of it: the handle sits ~20 px right of where it was.
  // (The curves follow the new tuning a moment later.)
  const moved = async () => {
    const b = (await handle.boundingBox())!;
    return b.x + b.width / 2 - x0;
  };
  await expect.poll(moved).toBeGreaterThan(12);
  expect(await moved()).toBeLessThan(30);
});

test("chart editor on a phone: with many filters each chip stays on one line and the row scrolls sideways (#1557)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const eq = [
    { id: "e1", on: true, target: "all", type: "peak", freq: 60, gain_db: -3, q: 1.4 },
    { id: "e2", on: true, target: "all", type: "lowshelf1", freq: 40, gain_db: 3 },
    { id: "e3", on: true, target: "all", type: "highshelf", freq: 200, gain_db: -2, q: 0.707 },
  ];
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, highPass: { ...DEFAULT_STATE.highPass, on: true }, eq } as typeof DEFAULT_STATE));
  const chart = page.locator("figure.chart").first();
  await chart.locator(".chart-edit").click();
  const row = chart.locator(".edit-chips");
  const chips = row.locator(".ui-chip");
  expect(await chips.count()).toBeGreaterThanOrEqual(6);
  // One line each (two Fb chips, HP, three EQ): no taller than a touch control, not three lines of text.
  const heights = await chips.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(Math.max(...heights)).toBeLessThanOrEqual(36);
  expect(await row.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  // + Add stays reachable at the end of the row.
  const add = row.getByRole("button", { name: /^Add/ });
  await add.scrollIntoViewIfNeeded();
  await expect(add).toBeInViewport();
});
