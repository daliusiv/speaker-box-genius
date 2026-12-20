import { expect, test } from "@playwright/test";
import { openBuild, start } from "./nav.ts";

// #1820: a port is drawn as an outline only; a drag from its middle did nothing.
for (const { wall, shape } of [
  { wall: "front", shape: "round" },
  { wall: "back", shape: "round" },
  { wall: "back", shape: "slot" },
  { wall: "left", shape: "round" },
] as const)
  test(`Move drivers and ports: a ${shape} port on the ${wall} is dragged from its middle`, async ({ page }, info) => {
    test.skip(info.project.name === "phone", "the same drawing; a drag by mouse");
    const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
    const d = DEFAULT_STATE.designs.find((x) => x.kind === "vented")!;
    const placed = { ...d, vent: { wall }, ...(shape === "slot" ? { shape: "slot" as const, slotWidth_cm: 12, slotHeight_cm: 4 } : {}) } as typeof d;
    const s = {
      ...DEFAULT_STATE,
      designs: DEFAULT_STATE.designs.map((x) => (x.id === d.id ? placed : x)),
      speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) },
      volume: { ...DEFAULT_STATE.volume, shape: "box" as const, width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: d.id },
    };
    await start(page, "/app/#" + encodeState(s));
    await openBuild(page);
    if (wall === "back") await page.getByRole("radiogroup", { name: "Face" }).getByRole("radio", { name: "Back" }).click();
    const port = page.locator(wall === "left" ? ".build-views .build-hole" : ".build-views svg.build-front .layout-port").first();
    await expect(port).toBeVisible();
    await page.getByRole("switch", { name: /^Move drivers/ }).click();
    const box = (await port.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 25, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await port.boundingBox())!.x - box.x).toBeGreaterThan(15);
  });
