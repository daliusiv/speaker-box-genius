import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

/** An impedance sweep of a finished box (the engine's REW cross-check). */
const ZMA = fileURLToPath(new URL("../../engine/test/fixtures/crosscheck/xsim/system.zma", import.meta.url));
const FRD = fileURLToPath(new URL("../../engine/test/fixtures/crosscheck/xsim/system.frd", import.meta.url));

/** The demo project's charts at this window size, the start dialog closed. */
async function demo(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByText("Explore the live demo project").click();
  await page.locator('figure[data-chart="response"] svg[role=img]').waitFor();
}

/** Charts on screen, in the order they show (their slot), with where and how big each is drawn. */
const onScreen = (page: Page) =>
  page.$$eval("figure.chart", (figs) =>
    figs
      .filter((f) => (f as HTMLElement).offsetParent !== null)
      .map((f) => {
        const r = f.getBoundingClientRect();
        const vb = f.querySelector<SVGSVGElement>("svg[role=img]")!.viewBox.baseVal;
        return { id: (f as HTMLElement).dataset.chart!, x: Math.round(r.x), y: Math.round(r.y), w: vb.width, h: vb.height };
      })
      .sort((a, b) => a.y - b.y || a.x - b.x),
  );

test.describe("desktop charts", () => {
  test.skip(({ isMobile }) => isMobile, "desktop layouts");

  for (const [w, h, drawn] of [
    [1280, 900, [865, 378]],
    [1366, 768, [951, 323]],
    [1440, 900, [1025, 378]],
  ] as const) {
    test(`${w} × ${h}: one per row, chart menus, no tab row or per-row switch`, async ({ page }) => {
      await demo(page, w, h);
      const charts = await onScreen(page);
      expect(charts.map((c) => c.id)).toEqual(["response", "excursion", "maxspl"]);
      expect(charts.map((c) => [c.w, c.h >= drawn[1]!])).toEqual(charts.map(() => [drawn[0], true]));
      await expect(page.getByRole("tablist", { name: "More charts" })).toHaveCount(0);
      await expect(page.getByRole("radiogroup", { name: "Charts per row" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Chart: Max SPL" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }

  test("1920 × 1080: two per row; picking a chart shown elsewhere swaps them; the choice survives a reload", async ({ page }) => {
    await demo(page, 1920, 1080);
    let charts = await onScreen(page);
    expect(charts.map((c) => c.id)).toEqual(["response", "excursion", "maxspl", "impedance"]);
    expect(charts[0]!.y).toBe(charts[1]!.y);
    expect(charts[0]!.w).toBeGreaterThan(700);
    await page.getByRole("button", { name: "Chart: Max SPL" }).click();
    await expect(page.getByRole("menuitemradio", { name: /Impedance/ })).toContainText("Shown bottom right: picking it swaps");
    await page.getByRole("menuitemradio", { name: /Impedance/ }).click();
    charts = await onScreen(page);
    expect(charts.map((c) => c.id)).toEqual(["response", "excursion", "impedance", "maxspl"]);
    await page.getByRole("radio", { name: "One chart per row" }).click();
    charts = await onScreen(page);
    expect(charts.map((c) => c.id)).toEqual(["response", "excursion", "impedance"]);
    await page.reload();
    await page.locator('figure[data-chart="response"] svg[role=img]').waitFor();
    expect((await onScreen(page)).map((c) => c.id)).toEqual(["response", "excursion", "impedance"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("every chart on screen has a chart menu, after Response is swapped out too", async ({ page }) => {
    await demo(page, 1920, 1080);
    await page.getByRole("button", { name: "Chart: Response" }).click();
    await page.getByRole("menuitemradio", { name: /Group delay/ }).click();
    const charts = await onScreen(page);
    expect(charts.map((c) => c.id)).toEqual(["delay", "excursion", "maxspl", "impedance"]);
    for (const c of charts) await expect(page.locator(`figure[data-chart="${c.id}"] .chart-pick`)).toHaveCount(1);
    // And back: any slot can show any chart.
    await page.getByRole("button", { name: "Chart: Group delay" }).click();
    await page.getByRole("menuitemradio", { name: /Response/ }).click();
    expect((await onScreen(page)).map((c) => c.id)).toEqual(["response", "excursion", "maxspl", "impedance"]);
  });

  test("cards in a row are the same height; a chart's note sits inside its card", async ({ page }) => {
    await demo(page, 1920, 1080);
    const box = (id: string) => page.locator(`figure[data-chart="${id}"]`).boundingBox();
    const [r, x, m, z] = await Promise.all(["response", "excursion", "maxspl", "impedance"].map(box));
    expect(Math.round(r!.height)).toBe(Math.round(x!.height));
    expect(Math.round(m!.height)).toBe(Math.round(z!.height));
    // The demo runs at 1 W: the excursion chart's low-power note is inside its card.
    await expect(page.locator('figure[data-chart="excursion"] .chart-foot .low-drive')).toBeVisible();
  });

  test("Measured shows only with a measurement; the Impedance chart's menu adds one", async ({ page }) => {
    await demo(page, 1920, 1080);
    await expect(page.getByRole("heading", { name: "Measured" })).toHaveCount(0);
    await page.getByRole("button", { name: "Chart: Impedance" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: /Add a measured impedance/ }).click();
    await (await chooser).setFiles(ZMA);
    await expect(page.getByRole("heading", { name: "Measured" })).toBeVisible();
  });

  test("2560 × 1440: two per row inside the 2400 px app", async ({ page }) => {
    await demo(page, 2560, 1440);
    const charts = await onScreen(page);
    expect(charts).toHaveLength(4);
    // 480 tall plots (a limits strip under Max SPL adds to its picture).
    expect(charts.map((c) => [c.w, c.h >= 480])).toEqual(charts.map(() => [968, true]));
    const app = await page.locator(".layout").boundingBox();
    expect(Math.round(app!.width)).toBe(2400);
  });

  test("a chart's title keeps its menu name in every view; the view shows in the plot's note", async ({ page }) => {
    await demo(page, 1280, 900);
    const response = page.locator('figure[data-chart="response"]');
    await response.getByRole("radio", { name: "dB SPL" }).click();
    await expect(response.getByRole("button", { name: "Chart: Response" })).toBeVisible();
    await expect(response.locator(".chart-detail")).toContainText("dB SPL");
    const excursion = page.locator('figure[data-chart="excursion"]');
    // "mm ▾" pill picker (#1345 item 15).
    await excursion.getByRole("button", { name: /^Show: / }).click();
    await page.getByRole("menuitemradio", { name: /^m\/s/ }).click();
    await expect(excursion.getByRole("button", { name: "Chart: Cone excursion" })).toBeVisible();
    await expect(excursion.locator(".chart-detail")).toContainText("velocity");
  });

  test("Edit is a toggle chip as tall as the scale pill", async ({ page }) => {
    await demo(page, 1280, 900);
    const response = page.locator('figure[data-chart="response"]');
    const edit = await response.getByRole("button", { name: "Edit" }).boundingBox();
    const scale = await response.getByRole("radiogroup", { name: "SPL scale" }).boundingBox();
    expect(Math.round(edit!.height)).toBe(Math.round(scale!.height));
  });
});

test("phone: tabs stay, titles are names (no chart menus)", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await page.goto("/app/");
  await page.getByText("Explore the live demo project").click();
  await page.locator('figure[data-chart="response"] svg[role=img]').waitFor();
  await expect(page.getByRole("tablist", { name: "Charts" })).toBeVisible();
  await expect(page.locator(".chart-pick")).toHaveCount(0);
  await expect(page.locator("figure.chart .chart-hint")).toHaveCount(0);
});

test("Measured: kit controls and Add menu; on a phone every control takes taps across 44 px and no text is under 12 px (#263)", async ({ page, isMobile }) => {
  test.skip(!isMobile, "touch: the kit's 44 px tap areas");
  // Added at desktop width (phones add measurements from Open), then checked at 390 px.
  await demo(page, 1280, 900);
  await page.getByRole("button", { name: "Chart: Response" }).click();
  let chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: /Add a measured/ }).click();
  await (await chooser).setFiles(FRD);
  const card = page.locator("section.ui-card").filter({ has: page.getByRole("heading", { name: "Measured" }) });
  await card.getByRole("button", { name: "Add a measurement" }).click();
  chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Impedance (.zma)" }).click();
  await (await chooser).setFiles(ZMA);
  await expect(card.locator(".measured-row")).toHaveCount(2);
  // Only the response row has a level and a match.
  await expect(card.getByLabel("Level")).toHaveCount(1);
  const eye = card.getByRole("button", { name: "Show system on the charts" }).first();
  await eye.click();
  await expect(eye).toHaveAttribute("aria-pressed", "false");

  await page.setViewportSize({ width: 390, height: 844 });
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await card.scrollIntoViewIfNeeded();
  const report = await card.evaluate((c) => {
    const misses: string[] = [];
    for (const el of c.querySelectorAll<HTMLElement>(".ui-card-head .ui-button, .measured-row .ui-button, .measured-row input:not(.ui-inline-text), .measured-row select")) {
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !el.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!el.contains(hit) && !shared)) misses.push(`${el.getAttribute("aria-label") ?? el.className} ${dy}`);
      }
    }
    const small = [...c.querySelectorAll<HTMLElement>("*")]
      .filter((e) => e.checkVisibility() && !e.closest(".sr-only") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
      .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12)
      .map((e) => e.textContent!.trim().slice(0, 20));
    // The name is an inline text with its kind under it (as box names in Boxes): 40 px visible, no overhang.
    for (const el of c.querySelectorAll<HTMLElement>(".measured-row .ui-inline-text")) if (el.getBoundingClientRect().height < 34) misses.push(`name ${el.getBoundingClientRect().height} px`);
    return { misses, small, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  expect(report).toEqual({ misses: [], small: [], overflow: false });
});

/** The demo's chart on a phone: its tab in the chart tabs. */
async function phoneChart(page: Page, tab: RegExp, id: string) {
  await page.getByRole("tablist", { name: "Charts" }).getByRole("tab", { name: tab }).click();
  const fig = page.locator(`figure[data-chart="${id}"]`);
  await fig.locator("svg[role=img]").waitFor();
  return fig;
}

test("chart-header pickers on a phone open as a window titled with their name", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await page.goto("/app/");
  await page.getByText("Explore the live demo project").click();
  await page.locator('figure[data-chart="response"] svg[role=img]').waitFor();
  const show = page.locator('dialog[aria-label="Show"]');
  // Cone excursion › Show.
  const x = await phoneChart(page, /Excursion/, "excursion");
  await x.getByRole("button", { name: "Show: mm" }).click();
  await expect(show).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-12-${info.project.name}.png` });
  await show.getByRole("menuitemradio", { name: /^%/ }).click();
  await expect(show).toHaveCount(0);
  await expect(x.getByRole("button", { name: "Show: %" })).toHaveText("%");
  // Max SPL › Show; Show and the Program picker stay on one header row.
  const m = await phoneChart(page, /Max SPL/, "maxspl");
  const pill = m.getByRole("button", { name: "Show: SPL" });
  const program = m.locator(".program-button");
  expect(Math.round((await pill.boundingBox())!.y)).toBe(Math.round((await program.boundingBox())!.y));
  await pill.click();
  await show.getByRole("menuitemradio", { name: /^Volts/ }).click();
  await expect(m.getByRole("button", { name: "Show: Volts" })).toHaveText("Volts");
  // Power › Show (a pill under 768 px only): each row its name and unit; then the split view's Box shown.
  const p = await phoneChart(page, /Power/, "power");
  await p.getByRole("button", { name: /^Show: / }).click();
  await expect(show.getByRole("menuitemradio", { name: /^Efficiency/ }).locator(".ui-menu-item-detail")).toHaveText("%");
  await show.getByRole("menuitemradio", { name: /^Where the power goes/ }).click();
  await p.getByRole("button", { name: /^Box shown: / }).click();
  const boxShown = page.locator('dialog[aria-label="Box shown"]');
  await expect(boxShown).toBeVisible();
  expect(await boxShown.getByRole("menuitemradio").count()).toBeGreaterThan(1);
});

test("chart-header pickers from 768 px: Show opens its list at the pill, no window", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  await demo(page, 1280, 900);
  for (const [chart, name] of [
    ["excursion", "Show: mm"],
    ["maxspl", "Show: SPL"],
  ] as const) {
    const pill = page.locator(`figure[data-chart="${chart}"]`).getByRole("button", { name });
    await pill.click();
    const menu = page.getByRole("menu", { name });
    await expect(menu).toBeVisible();
    // The list hangs from the pill (it flips above when there's no room below, as every list does).
    await expect(menu.locator("xpath=ancestor::div[contains(@class,'ui-menu')][1]").getByRole("button", { name })).toBeVisible();
    await expect(page.locator("dialog.ui-select-window")).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
});
