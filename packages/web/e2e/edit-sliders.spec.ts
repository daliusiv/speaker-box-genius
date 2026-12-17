import { expect, test, type Page } from "@playwright/test";
import { start } from "./nav.ts";

// The chart editor's sliders (#1548): Edit opens with the first box's tuning picked, its Fb slider
// moves the box like a drag on the chart (one undo step), and Cancel puts it back.

async function openEditor(page: Page) {
  await start(page);
  const chart = page.locator("figure.chart").first();
  await chart.locator(".chart-edit").click();
  return chart;
}

/** A pointer drag along a slider from its thumb, sideways by dx px. */
async function slide(page: Page, slider: ReturnType<Page["locator"]>, from: number, dx: number) {
  await slider.scrollIntoViewIfNeeded();
  const b = (await slider.boundingBox())!;
  const x = b.x + b.width * from;
  const y = b.y + b.height / 2;
  if (page.viewportSize()!.width < 768) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 10, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 10 });
    await page.mouse.up();
  }
}

const fbOf = async (chip: ReturnType<Page["locator"]>) => Number((await chip.textContent())!.match(/Fb ([\d.]+) Hz/)![1]);

test("Edit opens with the first box's tuning picked; its Fb slider retunes it in one undo step", async ({ page }) => {
  const chart = await openEditor(page);
  const chip = page.locator(".edit-chips .ui-chip", { hasText: /^Fb/ }).first();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  const panel = page.getByRole("group", { name: "Tuning" });
  await expect(panel).toContainText("Ported: tuning");
  const slider = panel.getByRole("slider", { name: "Fb" });
  await expect(slider).toBeVisible();
  const handle = chart.locator('[data-handle^="fb-"]').first();
  await expect(handle).toHaveClass(/selected/);

  const fb0 = await fbOf(chip);
  // The thumb sits at log(Fb/10)/log(20) of the track (D1: 10–200 Hz).
  const at = Math.log(fb0 / 10) / Math.log(20);
  await slide(page, slider, at, 40);
  await expect.poll(() => fbOf(chip)).toBeGreaterThan(fb0 + 1);
  // The field shows the same tuning as the chip.
  const fb1 = await fbOf(chip);
  await expect(panel.locator("input[inputmode=decimal]")).toHaveValue(String(Math.round(fb1 * 10) / 10));

  // The drag was one step: one undo puts the tuning back.
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect.poll(() => fbOf(chip)).toBeCloseTo(fb0, 1);
});

test("Cancel puts back a tuning moved with the slider", async ({ page }) => {
  await openEditor(page);
  const chip = page.locator(".edit-chips .ui-chip", { hasText: /^Fb/ }).first();
  const fb0 = await fbOf(chip);
  const slider = page.getByRole("group", { name: "Tuning" }).getByRole("slider", { name: "Fb" });
  await slider.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(() => fbOf(chip)).toBeGreaterThan(fb0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.locator(".chart-edit").first().click();
  await expect.poll(() => fbOf(page.locator(".edit-chips .ui-chip", { hasText: /^Fb/ }).first())).toBeCloseTo(fb0, 1);
});

test("a picked EQ point's Freq and Gain sliders move it", async ({ page }) => {
  await openEditor(page);
  await page.locator(".edit-chips").getByRole("button", { name: /^Add/ }).click();
  await page.getByRole("menuitem", { name: /Parametric/ }).dispatchEvent("click");
  const panel = page.getByRole("group", { name: "Filter settings" });
  const gain = panel.getByRole("slider", { name: "Gain" });
  await expect(panel.getByRole("slider", { name: "Freq" })).toBeVisible();
  await gain.focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowRight");
  // An arrow key is one 0.1 dB step (D3), and the field reads the same.
  await expect(panel.locator(".ui-field", { hasText: "Gain" }).locator("input[inputmode=decimal]")).toHaveValue("3");
  await expect(page.locator(".edit-chips .ui-chip", { hasText: /^Peaking/ })).toHaveText(/Peaking 40 Hz/);
});

test("with no box to tune, Edit opens with the high-pass picked; an EQ that is off gets no sliders", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const st = {
    ...DEFAULT_STATE,
    designs: DEFAULT_STATE.designs.filter((d) => d.kind === "sealed"),
    highPass: { ...DEFAULT_STATE.highPass, on: true },
    eq: [
      { id: "e1", on: true, target: "all", type: "peak" as const, freq: 60, gain_db: -3, q: 2 },
      { id: "e2", on: false, target: "all", type: "peak" as const, freq: 120, gain_db: -3, q: 2 },
    ],
  };
  await start(page, "/app/#" + encodeState(st));
  await page.locator("figure.chart").first().locator(".chart-edit").click();
  // Picked on open: no box, so the high-pass before the EQ points.
  await expect(page.locator(".edit-chips .ui-chip", { hasText: /^High-pass/ })).toHaveAttribute("aria-pressed", "true");
  const panel = page.getByRole("group", { name: "Filter settings" });
  await expect(panel.getByRole("slider", { name: "Freq" })).toBeVisible();
  // An EQ point that is off can't be moved, so it gets its fields but no sliders.
  await page.locator(".edit-chips .ui-chip", { hasText: /120 Hz/ }).click();
  await expect(panel.locator(".ui-field", { hasText: "Gain" })).toBeVisible();
  await expect(panel.getByRole("slider")).toHaveCount(0);
});

test("the Add menu shows when it opens upward, low on the screen (#1554)", async ({ page }) => {
  await openEditor(page);
  const add = page.locator(".edit-chips").getByRole("button", { name: /^Add/ });
  // Add near the window's foot: the list opens upward, over the chart, outside the sideways-scrolling chips row.
  await add.evaluate((a) => window.scrollBy(0, a.getBoundingClientRect().bottom - (innerHeight - 90)));
  await add.click();
  const item = page.getByRole("menuitem", { name: /Parametric/ });
  await expect(item).toBeVisible();
  const onTop = await item.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(onTop).toBe(true);
});
