import { expect, test, type Locator, type Page } from "@playwright/test";
import { start } from "./nav.ts";
import { SURFACES } from "./surfaces.ts";

/** The window's header: from edge to edge, 35 px on a desktop, a line under it, Close 8 px from the side. */
async function framed(dialog: Locator) {
  const d = (await dialog.boundingBox())!;
  const head = dialog.locator("header").first();
  const h = (await head.boundingBox())!;
  const close = (await head.getByRole("button", { name: "Close" }).boundingBox())!;
  const edge = await dialog.evaluate((e) => e.clientLeft);
  expect(Math.abs(h.x - d.x - edge)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(h.width - (d.width - 2 * edge))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(d.x + d.width - edge - (close.x + close.width) - 8)).toBeLessThanOrEqual(0.5);
  expect(await head.evaluate((e) => getComputedStyle(e).borderBottomWidth)).toBe("1px");
}

const middle = async (page: Page, l: Locator) => {
  const b = (await l.boundingBox())!;
  return Math.abs(b.y + b.height / 2 - page.viewportSize()!.height / 2);
};

test("#1725 items 2 and 25: Start a new project has the kit window's header, opens in the middle, with room under its last row", async ({ page }, info) => {
  const dialog = await SURFACES["launcher"]!.open(page);
  await framed(dialog);
  const last = (await dialog.getByRole("button", { name: /^Open a file/ }).boundingBox())!;
  const d = (await dialog.boundingBox())!;
  if (info.project.name === "phone") return;
  expect(await middle(page, dialog)).toBeLessThanOrEqual(1);
  expect(Math.abs(d.y + d.height - 1 - (last.y + last.height) - 16)).toBeLessThanOrEqual(1);
  // The assistant's steps stay where they were: near the top, so their header doesn't move with each step's height.
  await dialog.getByText("Find the best driver for my box or space").click();
  const steps = (await page.getByRole("dialog", { name: "Design assistant" }).boundingBox())!;
  expect(steps.y).toBeLessThan(page.viewportSize()!.height * 0.08);
});

test("#1725 item 25: the driver database has the kit window's header", async ({ page }) => {
  await SURFACES["library"]!.open(page);
  await framed(page.getByRole("dialog", { name: "Driver database" }));
});

test("#1725 item 18: Checks' arrows are in one column, with or without a value and in Other boxes", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const two = addWay(DEFAULT_STATE, "tweeter", newWay({ driverName: "Test tweeter", ts: { ...DEFAULT_STATE.ts, fs: 700, qms: 2, qes: 0.6, vas_l: 0.05, re: 5.6, sd_cm2: 7 } }));
  if (typeof two === "string") throw new Error(two);
  const ways = two.state.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: two.state.designs[1]!.id } : w));
  await start(page, "/app/#" + encodeState({ ...two.state, speaker: { ...two.state.speaker, ways }, drive: "watts", power: 400 }));
  await page.locator(".ck-badge").locator("visible=true").first().click();
  const panel = page.locator("aside.ck-panel, dialog.ck-sheet").locator("visible=true").first();
  await panel.locator(".ck-fold").waitFor();
  await expect(panel.locator(".ck-line:not(:has(.v))").first()).toBeVisible();
  await expect(panel.locator(".ck-line:has(.v)").first()).toBeVisible();
  const xs = await panel.locator(".ck-line .chev svg, .ck-fold > svg").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
  for (const x of xs) expect(Math.abs(x - xs[0]!)).toBeLessThanOrEqual(0.5);
});
