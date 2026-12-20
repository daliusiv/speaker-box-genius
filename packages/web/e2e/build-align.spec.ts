import { expect, test, type Locator, type Page } from "@playwright/test";
import { buildView, openBuild, start } from "./nav.ts";

/** Build's rows and tables line up (#1725 items 11, 14 to 17), and no table column is cut off (#1753). */
async function open(page: Page, roles: readonly ("subwoofer" | "mid" | "tweeter" | "supertweeter")[], extra: Partial<import("../src/state.ts").AppState> = {}) {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay } = await import("../src/speaker.ts");
  const port = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  let s: typeof DEFAULT_STATE = {
    ...DEFAULT_STATE,
    designs: DEFAULT_STATE.designs.map((d) => (d.id === port.id ? ({ ...d, vent: { wall: "back", x_cm: 12, y_cm: 37.5 } } as typeof d) : d)),
    speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: port.id } : w)) },
    volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: port.id },
  };
  s = { ...s, ...extra };
  for (const role of roles) {
    const r = addWay(s, role);
    if (typeof r === "string") throw new Error(r);
    s = r.state;
  }
  await start(page, "/app/#" + encodeState(s));
  await openBuild(page);
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
}

const middle = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return b.y + b.height / 2;
};
/** The middle of an element's own text. */
const textMiddle = (l: Locator) =>
  l.evaluate((e) => {
    const r = document.createRange();
    r.selectNodeContents(e);
    const b = r.getBoundingClientRect();
    return b.y + b.height / 2;
  });

test("#1725 item 11: Outside size's worked-out row has the same first line as the rows above it", async ({ page }) => {
  await open(page, ["mid", "tweeter"]);
  const size = page.locator("#panel-build details.ui-section", { has: page.locator("summary", { hasText: "Outside size" }) });
  if ((await size.getAttribute("open")) === null) await size.locator("summary").click();
  const row = (name: string) => size.locator(".ui-field", { has: page.locator(".ui-field-label", { hasText: new RegExp(`^${name}$`) }) });
  const worked = row("Depth").locator(".ui-field-label");
  await expect(row("Depth").locator(".ui-field-hint")).toBeVisible();
  const [w, h, d] = [await middle(row("Width").locator(".ui-field-label")), await middle(row("Height").locator(".ui-field-label")), await middle(worked)];
  expect(Math.abs(d - h - (h - w))).toBeLessThanOrEqual(1);
});

test("#1725 items 14 and 15: the Side section's heading, the tables' cells and the two notes line up", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "side by side on a desktop");
  await page.setViewportSize({ width: 1280, height: 1400 });
  await open(page, []);
  const views = page.locator(".build-views");
  const heading = views.getByRole("heading", { name: "Side section" });
  expect(Math.abs((await textMiddle(heading)) - (await middle(views.getByText("Move drivers and ports", { exact: true }))))).toBeLessThanOrEqual(1);
  expect(Math.abs((await textMiddle(heading)) - (await middle(views.getByRole("radiogroup", { name: "Face" }))))).toBeLessThanOrEqual(1);
  for (const table of await views.locator(".views-table").all()) {
    const name = await middle(table.locator("tbody th .way-badge").first());
    for (const cell of await table.locator("tbody tr").first().locator("td").all()) expect(Math.abs((await textMiddle(cell)) - name)).toBeLessThanOrEqual(1);
  }
  const place = views.locator(".ui-value-row", { hasText: "Port · back" }).locator(".ui-field-label");
  expect(Math.abs((await textMiddle(place)) - (await textMiddle(views.getByText(/^~ estimated from the cutout/))))).toBeLessThanOrEqual(1);
});

test("#1725 item 15: the two notes are level when the drawings differ in height", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "side by side on a desktop");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const drawings: number[] = [];
  for (const { roles, size } of [
    { roles: ["mid", "tweeter"], size: { width_cm: 40, height_cm: 50, depth_cm: 106 } },
    { roles: ["mid", "tweeter", "supertweeter", "subwoofer"], size: { width_cm: 30, height_cm: 114, depth_cm: 65 } },
  ] as const) {
    await open(page, roles, { volume: { ...DEFAULT_STATE.volume, shape: "box", wall_mm: 18, link: DEFAULT_STATE.designs.find((d) => d.kind === "vented")!.id, ...size } });
    for (const width of [1180, 1280, 1600]) {
      await page.setViewportSize({ width, height: 1400 });
      const views = page.locator(".build-views");
      const place = views.locator(".ui-value-row", { hasText: /port · (back|front)/i }).locator(".ui-field-label");
      const note = views.getByText(/^~ estimated from the cutout/);
      await expect(note).toBeVisible();
      const [front, side] = await Promise.all((await views.locator(".build-view > svg").all()).map(async (d) => (await d.boundingBox())!));
      expect(side!.x).toBeGreaterThan(front!.x + front!.width);
      drawings.push(Math.abs(front!.height - side!.height));
      await expect.poll(async () => Math.abs((await textMiddle(place)) - (await textMiddle(note)))).toBeLessThanOrEqual(1);
    }
  }
  expect(Math.max(...drawings)).toBeGreaterThan(20);
});

test("#1725 item 15: the two tables are level in a sealed box and one with passive radiators too", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "side by side on a desktop");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const drawings: number[] = [];
  for (const kind of ["sealed", "pr"] as const) {
    const box = DEFAULT_STATE.designs.find((d) => d.kind === kind)!;
    await open(page, ["mid", "tweeter"], {
      speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: box.id } : w)) },
      volume: { ...DEFAULT_STATE.volume, shape: "box", wall_mm: 18, link: box.id, width_cm: 40, height_cm: 50, depth_cm: 106 },
    });
    for (const width of [1180, 1366, 1600]) {
      await page.setViewportSize({ width, height: 1400 });
      const tops = (sel: string) => page.locator(".build-views .build-view").locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
      await expect.poll(async () => {
        const [a, b] = await tops(".views-table");
        return Math.abs(a! - b!);
      }).toBeLessThanOrEqual(1);
      const [front, side] = await page.locator(".build-view > svg").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      drawings.push(Math.abs(front! - side!));
    }
  }
  expect(Math.max(...drawings)).toBeGreaterThan(20);
});

test("#1725 item 16: Show the inside is on the line of Angle and Take apart, its note below", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "one row on a desktop");
  await page.setViewportSize({ width: 1707, height: 1000 });
  await open(page, []);
  await buildView(page, "3D");
  const controls = page.locator(".box3d-controls");
  const label = (name: string) => controls.locator(".ui-field-label", { hasText: name });
  const inside = controls.getByRole("switch");
  if (!(await inside.isChecked())) await inside.click();
  await expect(controls.getByText("The walls are see-through.")).toBeVisible();
  const line = await middle(label("Angle"));
  expect(Math.abs((await middle(label("Take apart"))) - line)).toBeLessThanOrEqual(1);
  expect(Math.abs((await middle(label("Show the inside"))) - line)).toBeLessThanOrEqual(1);
  expect(Math.abs((await middle(inside)) - line)).toBeLessThanOrEqual(1);
});

test("#1725 item 17: beside the cut table, Sheet, W, H and Kerf share one line and show their whole numbers", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "side by side on a desktop");
  for (const width of [1520, 1707]) {
    await page.setViewportSize({ width, height: 1200 });
    if (width === 1520) await open(page, []);
    const fields = page.locator(".build-sheets .ui-inline-fields");
    const [sheet, cut] = [(await page.locator(".build-sheets").boundingBox())!, (await page.locator(".cut-table-wrap").boundingBox())!];
    expect(sheet.x).toBeGreaterThan(cut.x + cut.width);
    const tops = await Promise.all((await fields.locator(".ui-field").all()).map(async (f) => Math.round((await f.boundingBox())!.y)));
    expect(tops).toHaveLength(4);
    expect(new Set(tops).size).toBe(1);
    for (const input of await fields.locator("input").all()) expect(await input.evaluate((e: HTMLInputElement) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test("#1725 item 17: Kerf shows its whole number in inches and with a decimal", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "side by side on a desktop");
  await page.setViewportSize({ width: 1520, height: 1200 });
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const cut = (e: HTMLInputElement) => e.scrollWidth - e.clientWidth;
  await open(page, [], { settings: { ...DEFAULT_STATE.settings, units: "imperial" } });
  const inputs = page.locator(".build-sheets .ui-inline-fields input");
  await expect(inputs.last()).toHaveValue(/^0\.118/);
  for (const input of await inputs.all()) expect(await input.evaluate(cut)).toBeLessThanOrEqual(0);
  const tops = await Promise.all((await page.locator(".build-sheets .ui-inline-fields .ui-field").all()).map(async (f) => Math.round((await f.boundingBox())!.y)));
  expect(new Set(tops).size).toBe(1);
  await open(page, []);
  await inputs.last().fill("12.5");
  await inputs.last().blur();
  await expect(inputs.last()).toHaveValue("12.5");
  expect(await inputs.last().evaluate(cut)).toBeLessThanOrEqual(0);
});

test("#1753: with five ways, every column of both Views tables shows", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "side by side on a desktop");
  await page.setViewportSize({ width: 1366, height: 1400 });
  await open(page, ["mid", "tweeter", "supertweeter", "subwoofer"]);
  const [front, side] = [page.getByRole("group", { name: /^Front/ }), page.getByRole("group", { name: "Side section" })];
  const last = (t: Locator) => t.locator(".views-table thead th").last();
  const [f, s] = [(await front.boundingBox())!, (await side.boundingBox())!];
  const [toNext, magnet] = [(await last(front).boundingBox())!, (await last(side).boundingBox())!];
  expect(toNext.x + toNext.width).toBeLessThanOrEqual(f.x + f.width + 0.5);
  expect(magnet.x + magnet.width).toBeLessThanOrEqual(s.x + s.width + 0.5);
  expect(f.x + f.width).toBeLessThan(s.x);
});
