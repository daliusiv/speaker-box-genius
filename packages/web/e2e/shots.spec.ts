import { test } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

/**
 * `pnpm shots [surface…]`: screenshots of screens at 390 (phone) and 1280 (desktop) px into
 * packages/web/shots/, to attach to a UI PR and compare with the nearest clean screen.
 * Skipped in the normal e2e run (it compares nothing).
 */
const wanted = process.env.SHOTS?.split(",").filter(Boolean);
if (process.env.SHOTS_CHROME) test.use({ launchOptions: { executablePath: process.env.SHOTS_CHROME } });

for (const [name, surface] of Object.entries(SURFACES)) {
  test(`shots ${name}`, async ({ page }, info) => {
    test.skip(process.env.SHOTS === undefined || (!!wanted?.length && !wanted.includes(name)), "pnpm shots only");
    test.skip(surface.only !== undefined && surface.only !== info.project.name, `${surface.only} only`);
    const root = await surface.open(page);
    await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
    // A screen taller than the window: grow the window (same width) so sticky bars don't cover it.
    const box = await root.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { bottom: r.bottom + window.scrollY, height: r.height };
    });
    const size = page.viewportSize()!;
    if (box.bottom > size.height) await page.setViewportSize({ width: size.width, height: Math.ceil(box.bottom) + 16 });
    const path = `shots/${name}-${info.project.name}.png`;
    if (!surface.spill) return void (await root.screenshot({ path, animations: "disabled" }));
    // The element and everything shown inside it, wherever it is drawn (a list opening upward).
    const clip = await root.evaluate((el) => {
      const rs = [el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const x = Math.max(0, Math.min(...rs.map((r) => r.left)));
      const y = Math.max(0, Math.min(...rs.map((r) => r.top)));
      const right = Math.min(window.innerWidth, Math.max(...rs.map((r) => r.right)));
      const bottom = Math.min(window.innerHeight, Math.max(...rs.map((r) => r.bottom)));
      return { x, y, width: right - x, height: bottom - y };
    });
    await page.screenshot({ path, clip, animations: "disabled" });
  });
}
