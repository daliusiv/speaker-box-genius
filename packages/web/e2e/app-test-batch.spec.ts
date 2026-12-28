import { expect, test, type Page } from "@playwright/test";
import { choose, openSystem, phoneBar, start, systemChart } from "./nav.ts";
import { SURFACES } from "./surfaces.ts";

// Small fixes from the full app test of 24 Dec 2026 (#1970), the ones only a browser shows.
// Playwright hides scrollbars in headless Chromium: show them, as a browser does.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** A capacitor across the default woofer: the impedance keeps falling, so its minimum is at the right end of the chart. */
async function minimumAtTheEnd(page: Page) {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  if (typeof r === "string") throw new Error(r);
  const s = r.state;
  const ways = s.speaker.ways.map((w, i) => ({ ...w, network: [{ pos: i === 0 ? ("shunt" as const) : ("series" as const), kind: "C" as const, C: i === 0 ? 4.7 : 0.5 }] }));
  await start(page, "/app/#" + encodeState({ ...s, speaker: { ...s.speaker, ways } }));
  await openSystem(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await systemChart(page, "Impedance");
  return page.locator('figure[data-chart="system-z"]');
}

test("item 2: a Minimum at the chart's right end has its label left of the dot, whole", async ({ page }) => {
  const chart = await minimumAtTheEnd(page);
  const label = chart.locator(".point-label", { hasText: /^Minimum / });
  await expect(label).toBeVisible();
  const at = await label.evaluate((t) => {
    const svg = (t as SVGTextElement).ownerSVGElement!;
    const b = (t as SVGTextElement).getBBox();
    const plot = svg.querySelector("clipPath rect")!;
    return { left: b.x, right: b.x + b.width, from: Number(plot.getAttribute("x")), to: Number(plot.getAttribute("x")) + Number(plot.getAttribute("width")) };
  });
  expect(at.right).toBeLessThanOrEqual(at.to);
  expect(at.left).toBeGreaterThanOrEqual(at.from);
});

test("item 3: in the Design assistant's results only the list scrolls", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 });
  const dialog = await SURFACES["assistant-results"]!.open(page);
  const room = await dialog.evaluate((d) => ({ window: d.scrollHeight - d.clientHeight, list: d.querySelector(".assist-body")!.scrollHeight - d.querySelector(".assist-body")!.clientHeight }));
  expect(room.window).toBe(0);
  expect(room.list).toBeGreaterThan(0);
});

test("item 3: the Design assistant's window still doesn't scroll when its list gets shorter", async ({ page }) => {
  test.skip(phoneBar(page), "wide screens only: a phone's window fills the screen");
  test.setTimeout(120_000);
  // Room for the sealed boxes and for the limits, not for every result.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1000 });
  const dialog = await SURFACES["assistant-results"]!.open(page);
  const list = dialog.locator(".assist-body");
  // How far the window itself scrolls, and the width its scrollbar takes.
  const scrolls = () =>
    dialog.evaluate((d) => {
      d.scrollTop = 500;
      const by = d.scrollTop;
      d.scrollTop = 0;
      return { by, bar: (d as HTMLElement).offsetWidth - d.clientWidth - 2 * d.clientLeft };
    });
  expect(await list.evaluate((b) => b.scrollHeight - b.clientHeight)).toBeGreaterThan(0);
  await dialog.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: "Sealed" }).click();
  await expect.poll(scrolls).toEqual({ by: 0, bar: 0 });
  await dialog.getByRole("list", { name: "Steps" }).getByRole("button").first().click();
  await expect(dialog.locator(".assist-card")).toHaveCount(0);
  await expect.poll(scrolls).toEqual({ by: 0, bar: 0 });
});

test("item 5: a front horn's drawing shows the whole of its driver label", async ({ page }) => {
  test.setTimeout(90_000);
  const card = await SURFACES["boxes-line"]!.open(page);
  await choose(card, "Preset", "Front horn");
  const label = card.locator(".line-drawing text", { hasText: "driver + chambers" });
  await expect(label).toHaveCount(1);
  const b = await label.evaluate((t) => {
    const x = (t as SVGTextElement).getBBox();
    return { left: x.x, right: x.x + x.width };
  });
  expect(b.left).toBeGreaterThanOrEqual(0);
  expect(b.right).toBeLessThanOrEqual(400);
});

test("item 7: a car-audio driver opened for a subwoofer goal is the Subwoofer", async ({ page }) => {
  test.setTimeout(120_000);
  // The surface's made-up subwoofers, listed as car-audio drivers.
  const route = page.route.bind(page);
  page.route = (url, handler) =>
    route(url, (r, q) => {
      const fulfill = r.fulfill.bind(r);
      r.fulfill = (o) => fulfill({ ...o, body: String(o?.body).replaceAll('"type":"subwoofer"', '"type":"car-audio"') });
      return handler(r, q);
    });
  const dialog = await SURFACES["assistant-results"]!.open(page);
  await dialog.locator(".assist-card").first().getByRole("button", { name: "Open", exact: true }).click();
  await expect(dialog).toBeHidden();
  const bar = phoneBar(page) ? page.locator("nav.phone-nav") : page.locator("nav.speaker-bar");
  await expect(bar).toContainText("Subwoofer");
});
