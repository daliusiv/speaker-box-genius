import { expect, test, type Page } from "@playwright/test";
import { start } from "./nav.ts";

// A way's charts: an axis and labels that can be read (#1720 items 1 and 4, #1754, #1755).

/** A two-way speaker after Build crossover: the woofer's stop band falls to about −50 dB. */
const CROSSED = "#z=lVRdU9swEPwrme2rYmzFjhO9QegbA53y2GEysnUmGmwrSEpCm_F_78j5pJRS3nzy3t7eaU9brCFSBmX1muyVla2CwNcX2SxrGlyulDZgWJoNWYiEoZBVVRPEFqaF8HZFHcPa1KumP6x1-wQBlYBB0dIv5mUDwacR78KB04-tg_ixhVYH2JPuSzqSNSkwtDJQ4X4Xd-yA5Sfsmlp_jv1mrH-FHZ2wS3uGk87pNQ2sVFp6Yx26Bwa3JPkU2ttiI3-eydsEedaEdrExpqKeivzG2KcetTSuV241uVPFGzDcQPAonTDYG4g4yidB2x6-WLX-hJ6BYQYxmkTpGebvlEnE0wNllnxEOYmytHs4DmXDT934DZH_z3b2bEkeZe9W3OuLo3GcHQSORu_3c2g6jaYfcfIo5wfKCQ_3pds1Wb8zH4MzK1v23tvnKemlWxAFqsqGk7LIlaJKUp7QuFI5GH41EgIJxWWZVXKSKp6VeQGGhqRbWVJ3LQQ0lcHHRRBXDGVpVs7r0l24gk-tkuWwjON4mH7hxZTLXCZJnk_QBY3GL8jurLTbrNu9q68Glweawf0Vn36_vpwNZz0N_tzCc_Dx553Vj7r9QBEYvAszqRzEOI4ZnhsXZskZnsmFWU4Znn3_NU4Z1tLN6xDEPE6DxwhixODUvGw4xDQaMzSNmz8GTJoxFHXv8I6hpnmz6FMzhpdGvsybJoQ8Y1jSfAORBAH_XH5dnJb01gwK89Jv5uld2fV-rd1yLzPpx1zKQrfkA8KZeh3S-1cHHUOla-pn8Ob6xfb4yLy-gYG3siQVBdscte2Cz5ngIiR17K3BPiwdjHksvQs-WTokdV3X_QY";
/** The demo's three boxes at the driver's rated 250 W: the deep-bass label lies across two curves. */
const RATED = "#z=Vc6xCsIwFIXhV5EzZ9CqSzYFd8FROlzIVULbJNzURCl5d4kireOB78A_IUHvFIzYxHIUcgYapycNoefV4WGsh0LwmQW62a8VDEd7dxH6OsFWbDZQ6OznGJl6NlBwNDA0Lt9d1M82s03sxqU9exn_7Ha2QRaOYrSJV0LG0uglorQKMTB1NXJCptciL9c88X29Zu9vLChtKW8";

/** Show one of a way's charts: the tabs under Response on a phone, the last chart's own menu on a desktop. */
async function showChart(page: Page, name: RegExp) {
  const tabs = page.getByRole("tablist", { name: "Charts" });
  if (await tabs.isVisible()) return tabs.getByRole("tab", { name }).first().click();
  await page.locator(".chart-pick button").locator("visible=true").last().click();
  await page.getByRole("menuitemradio", { name }).first().click();
}

const svgOf = (page: Page, id: string) => page.locator(`figure[data-chart="${id}"] svg[role=img]`).locator("visible=true").first();

test("Response in dB SPL: with a crossover the axis is a window under the loudest level (#1720)", async ({ page }) => {
  await start(page, "/app/" + CROSSED);
  const figure = page.locator('figure[data-chart="response"]').locator("visible=true").first();
  if (!(await figure.isVisible())) await page.getByRole("tab", { name: /Charts|Woofer/ }).locator("visible=true").first().click();
  await figure.getByRole("radio", { name: "dB SPL" }).click();
  await expect(svgOf(page, "response").locator("text.tick", { hasText: /^84$/ })).toBeVisible();
  const ticks = (await svgOf(page, "response").locator("text.tick").allTextContents()).filter((t) => /^−?\d+$/.test(t));
  expect(ticks.filter((t) => t.startsWith("−"))).toEqual([]);
});

test("Response in dB SPL: a steep high-pass on a way with no crossover keeps the whole axis, not the window (#1720)", async ({ page }) => {
  // 24 dB/oct at 400 Hz takes the deep bass far down, as a crossover would, but nothing is crossed.
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, highPass: { ...DEFAULT_STATE.highPass, on: true, order: 4, freq: 400 } }));
  const figure = page.locator('figure[data-chart="response"]').locator("visible=true").first();
  if (!(await figure.isVisible())) await page.getByRole("tab", { name: /Charts|Woofer/ }).locator("visible=true").first().click();
  await figure.getByRole("radio", { name: "dB SPL" }).click();
  await expect(svgOf(page, "response").locator("text.tick", { hasText: /^500$/ })).toBeVisible();
  // The window under the loudest level has no negative numbers; the whole axis goes below 0 dB SPL.
  await expect(svgOf(page, "response").locator("text.tick", { hasText: /^−\d+$/ }).first()).toBeVisible();
});

test("Cone excursion: the deep-bass label is drawn over the curves, not under them (#1720)", async ({ page }) => {
  await start(page, "/app/" + RATED);
  if (!(await svgOf(page, "excursion").isVisible())) await showChart(page, /Excursion/);
  const label = svgOf(page, "excursion").locator("text", { hasText: "Deep bass: 2 × Xmax" });
  await expect(label).toBeVisible();
  // Later in the drawing is on top: no curve comes after the label.
  const curvesAfter = await label.evaluate((t) => [...t.closest("svg")!.querySelectorAll("path[fill=none]")].filter((p) => t.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).length);
  expect(curvesAfter).toBe(0);
});

test.describe("phone", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone layout");
    await start(page, "/app/" + RATED);
  });

  test("PR excursion and Port speed: the texts end inside the plot, uncut (#1754)", async ({ page }) => {
    await showChart(page, /PR excursion/);
    const band = svgOf(page, "pr").locator("text", { hasText: "of PR Xmax" });
    await expect(band).toContainText("Over 75 % of PR Xmax: suspension stiffens");
    const right = async (id: string) => svgOf(page, id).evaluate((s) => s.getBoundingClientRect().right);
    expect(await band.evaluate((t) => t.getBoundingClientRect().right)).toBeLessThanOrEqual(await right("pr"));
    await showChart(page, /Port speed/);
    const detail = svgOf(page, "port").locator("text.chart-detail");
    expect(await detail.evaluate((t) => t.firstChild!.textContent)).toMatch(/^peak · at the flares · 250 W · Mach 0\.1 = \d+ m\/s$/);
  });

  test("Impulse: the lowest number and the axis unit are apart; Efficiency: the reference label is clear of the curves (#1755)", async ({ page }) => {
    await showChart(page, /Impulse/);
    const svg = svgOf(page, "transient");
    const bottom = await svg.locator("text.tick", { hasText: /^−1$/ }).evaluate((t) => t.getBoundingClientRect().bottom);
    expect(await svg.locator("text.unit-label").evaluate((t) => t.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bottom - 2);
    await showChart(page, /Power/);
    const eff = svgOf(page, "power");
    const label = eff.locator("text", { hasText: "(reference)" });
    await expect(label).toBeVisible();
    const crossed = await eff.evaluate((s) => {
      const r = [...s.querySelectorAll("text")].find((t) => t.textContent!.includes("(reference)"))!.getBoundingClientRect();
      return [...s.querySelectorAll<SVGPathElement>("path[fill=none]:not(.limit)")].some((p) => {
        const m = p.getScreenCTM()!;
        const n = p.getTotalLength();
        for (let d = 0; d <= n; d += 2) {
          const at = p.getPointAtLength(d).matrixTransform(m);
          if (at.x > r.left && at.x < r.right && at.y > r.top && at.y < r.bottom) return true;
        }
        return false;
      });
    });
    expect(crossed).toBe(false);
  });

  test("Efficiency: with no room near its line the reference label stays on the line, over the curves (#1872)", async ({ page }) => {
    // A compared driver's curves fill the plot from the line up.
    const { readFileSync } = await import("node:fs");
    const { decodeStateAny, encodeState } = await import("../src/state.ts");
    const { driverFromRecord } = await import("../src/library.ts");
    const id = "18-sound/8cx401f";
    const d = driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8")));
    const s = (await decodeStateAny(RATED.slice(1)))!;
    const compare = { driverName: d.name, driverBrand: d.brand, driverId: id, ts: d.ts, xmax_mm: d.xmax_mm, pe_w: d.pe_w, le_mh: 0.5, drivers: 1, wiring: "parallel" };
    await page.goto("about:blank");
    await start(page, "/app/#" + encodeState({ ...s, compare } as unknown as typeof s));
    await showChart(page, /Power/);
    const eff = svgOf(page, "power");
    await expect(eff.locator("text", { hasText: "(reference)" })).toBeVisible();
    await expect
      .poll(() =>
        eff.evaluate((svg) => {
          const label = [...svg.querySelectorAll("text")].find((t) => t.textContent!.includes("(reference)"))!;
          return Math.round(Number(svg.querySelector("line.limit")!.getAttribute("y1")) - Number(label.getAttribute("y")));
        }),
      )
      .toBe(4);
  });
});
