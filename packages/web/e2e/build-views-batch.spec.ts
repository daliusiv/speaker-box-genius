import { expect, test, type Page } from "@playwright/test";
import { buildView, openBuild, start } from "./nav.ts";

type State = import("../src/state.ts").AppState;

async function open(page: Page, s: State) {
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(s));
  await openBuild(page);
  const views = page.locator(".phone-tabs").getByRole("tab", { name: /Views/ });
  if (await views.isVisible()) await views.click();
}

/** #1753: five columns need about 415 px and a phone's card has 340: the last one was cut off with nothing saying so. */
test("Build › Views: the Side table fits its card, without the magnet on a phone (#1753)", async ({ page }, info) => {
  const { DEFAULT_STATE } = await import("../src/state.ts");
  await open(page, DEFAULT_STATE);
  await buildView(page, "Side");
  const table = page.locator(".build-views table.views-table", { has: page.getByRole("columnheader", { name: "Depth" }) }).locator("visible=true");
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Magnet" })).toHaveCount(info.project.name === "phone" ? 0 : 1);
  const over = await table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

/** #1836: a port on the front or back did nothing when dragged in the Side section. */
for (const { wall, shape, x_cm } of [
  { wall: "back", shape: "round", x_cm: undefined },
  { wall: "back", shape: "bent", x_cm: 15 },
  { wall: "front", shape: "slot", x_cm: 25 },
  { wall: "back", shape: "PR", x_cm: undefined },
] as const)
  test(`Move drivers and ports: a ${shape}${shape === "PR" ? "" : " port"} on the ${wall} drags up and down in the Side section (#1836)`, async ({ page }, info) => {
    test.skip(info.project.name === "phone", "the switch is on Front and Back there; a drag by mouse");
    const { DEFAULT_STATE } = await import("../src/state.ts");
    const d = DEFAULT_STATE.designs.find((x) => x.kind === (shape === "PR" ? "pr" : "vented"))!;
    const own = shape === "slot" ? { shape: "slot" as const, slotWidth_cm: 12, slotHeight_cm: 4 } : shape === "bent" ? { bend: 1 as const } : {};
    const placed = { ...d, ...own, vent: { wall, y_cm: 25, ...(x_cm ? { x_cm } : {}) } } as typeof d;
    await open(page, {
      ...DEFAULT_STATE,
      designs: DEFAULT_STATE.designs.map((x) => (x.id === d.id ? placed : x)),
      speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) },
      volume: { ...DEFAULT_STATE.volume, shape: "box" as const, width_cm: 40, height_cm: 60, depth_cm: 45, wall_mm: 18, link: d.id },
    });
    // Under the drawing: "Port · back 20.0 cm from left, 25.0 cm from top".
    const line = page.locator(".build-views .views-under").first();
    const cells = async () => /(?:Port|Passive radiators) · \w+\s*([\d.]+) cm from left, ([\d.]+) cm from top/.exec(await line.innerText())!.slice(1).map(Number);
    const [left, top] = await cells();
    const port = page.locator(shape === "PR" ? ".build-side .build-pr" : ".build-side .build-port").first();
    const drag = async () => {
      const box = (await port.boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      // Sideways too: only the height follows.
      await page.mouse.move(x + 40, y + 40, { steps: 6 });
      await page.mouse.up();
    };
    // Off, the drawing can't be changed.
    await drag();
    expect(await cells()).toEqual([left, top]);
    await page.getByRole("switch", { name: /^Move drivers/ }).click();
    // On a touch screen the drag moves the hole, not the page.
    await expect(page.locator(".build-views svg.build-side")).toHaveCSS("touch-action", "none");
    await drag();
    await expect.poll(async () => (await cells())[1]! - top!).toBeGreaterThan(2);
    expect((await cells())[0]).toBe(left);
    // One undo step.
    await page.keyboard.press("Control+z");
    await expect.poll(cells).toEqual([left, top]);
  });

/** #1874: Back stops being offered with the last port: Front was marked, but the 3D view was shown. */
test("Build › Views, phone: Back falls back to Front when the port goes (#1874)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "a wide card shows the front and side together");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const boxed = (kind: "vented" | "sealed") => DEFAULT_STATE.designs.find((x) => x.kind === kind)!.id;
  const on = (id: string) => ({
    ...DEFAULT_STATE,
    speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: id } : w)) },
    volume: { ...DEFAULT_STATE.volume, shape: "box" as const, link: id },
  });
  await open(page, on(boxed("vented")));
  const face = page.locator(".build-views").getByRole("radiogroup", { name: "View" });
  await face.getByRole("radio", { name: "Back" }).click();
  await expect(page.locator(".build-views svg.build-front")).toHaveAttribute("aria-label", /^Back/);
  await page.locator(".phone-tabs").getByRole("tab", { name: /Cabinet/ }).click();
  // "Built for" opens the way's Boxes: the sealed box goes in the speaker instead.
  await page.locator("#panel-build").getByRole("button", { name: /^Ported .*›$/ }).click();
  await page.locator(`#panel-boxes .bx-card[data-kind="sealed"]`).getByRole("button", { name: "Use this box in the speaker" }).click();
  await openBuild(page);
  await page.locator(".phone-tabs").getByRole("tab", { name: /Views/ }).click();
  await expect(face.getByRole("radio", { name: "Back" })).toHaveCount(0);
  await expect(face.getByRole("radio", { name: "Front" })).toBeChecked();
  await expect(page.locator(".build-views svg.build-front")).toBeVisible();
});
