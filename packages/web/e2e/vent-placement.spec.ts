import { expect, test, type Page } from "@playwright/test";
import { openBuild, start, openView } from "./nav.ts";

/**
 * #1065: a port placed in Build like a driver: its wall and centre in the Woofer's Ways row, the
 * distance from the cone that gives (the charts use it), the Back view, the holes' table, the
 * cut list, the link, and Boxes › Position for the box in the speaker.
 */
type State = import("../src/state.ts").AppState;

async function portedDemo(): Promise<State> {
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const d = DEFAULT_STATE.designs.find((x) => x.kind === "vented")!;
  let s = { ...DEFAULT_STATE } as State;
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } };
  return { ...s, volume: { ...s.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: d.id } };
}

const ways = (page: Page) => page.locator("#panel-build .ui-card", { has: page.getByRole("heading", { name: "Ways", exact: true }) });

test("the mockup's port on the back: typed in the Ways row, 57 cm farther than the cone, drawn in Back, cut and kept in the link", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const { encodeState, decodeStateAny } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(await portedDemo()));
  await openBuild(page);
  const row = ways(page).locator("details.ui-section").first();
  if ((await row.getAttribute("open")) === null) await row.locator("summary").click();
  // Placed by Build on the front: no distance line.
  await expect(row.getByRole("button", { name: "Wall: Front" })).toBeVisible();
  await expect(row).not.toContainText("Farther than the cone");
  await row.getByRole("button", { name: "Wall: Front" }).click();
  // A Bottom note; Both sides needs 2 ports.
  await expect(page.getByRole("menuitemradio", { name: /Both sides/ })).toBeDisabled();
  if (phone) {
    const win = page.locator('dialog[aria-label="Wall"]');
    await expect(win).toBeVisible();
    // Its reason is its line, in view.
    await expect(win.getByRole("menuitemradio", { name: /Both sides/ }).locator(".ui-menu-item-desc")).toBeVisible();
    await expect(win.getByRole("menuitemradio", { name: /Both sides/ }).locator(".ui-menu-item-desc")).not.toBeEmpty();
  }
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-9-${info.project.name}.png` });
  await page.getByRole("menuitemradio", { name: /^Back/ }).click();
  const fields = row.locator(".ui-field");
  await fields.filter({ hasText: "From left" }).nth(1).getByRole("textbox").fill("12");
  await fields.filter({ hasText: "From left" }).nth(1).getByRole("textbox").press("Enter");
  await fields.filter({ hasText: "From top" }).nth(1).getByRole("textbox").fill("37.5");
  await fields.filter({ hasText: "From top" }).nth(1).getByRole("textbox").press("Enter");
  await expect(row).toContainText("Farther than the cone57.0 cm");
  await expect(row).toContainText("Round the right side.");
  // The link keeps it, from the left seen from behind (D15).
  await expect.poll(async () => ((await decodeStateAny(new URL(page.url()).hash))?.designs.find((d) => d.kind === "vented") as { vent?: unknown } | undefined)?.vent).toEqual({ wall: "back", x_cm: 12, y_cm: 37.5 });
  // The holes' table and the cut list say the same.
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Views/ }).click();
  await expect(page.locator(".build-views .ui-value-row").filter({ hasText: "Port · back" })).toContainText("12.0 cm from left, 37.5 cm from top");
  if (phone) await page.locator(".build-views .ui-card").getByRole("radio", { name: "Back", exact: true }).click();
  else await page.getByRole("radiogroup", { name: "Face" }).getByRole("radio", { name: "Back" }).click();
  await expect(page.getByRole("img", { name: /^Back 40 × 50 cm, seen from behind/ })).toBeVisible();
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ }).click();
  await expect(page.locator(".cut-table:not(.views-table)")).toContainText("120 mm from the left");
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/shots/1065-build-${info.project.name}.png`, fullPage: true });
});

test("Boxes › Position for the box in the speaker: placed in Build, with Further away by… as the override", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const { encodeState } = await import("../src/state.ts");
  const s = await portedDemo();
  const d = s.designs.find((x) => x.kind === "vented")!;
  const placed = { ...s, designs: s.designs.map((x) => (x.id === d.id ? { ...x, vent: { wall: "back" as const, x_cm: 12, y_cm: 37.5 } } : x)) } as State;
  await start(page, "/app/#" + encodeState(placed));
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  else await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
  const card = page.locator("#panel-boxes .bx-card").filter({ hasText: "In the speaker" }).first();
  if (!(await card.getByText("Placed in Build").isVisible())) await card.getByText(/^Port$/).first().click();
  await expect(card.getByRole("button", { name: "Back · 57 cm farther ›" })).toBeVisible();
  await expect(card.getByText("Placed in Build")).toBeVisible();
  // It starts where the rows' labels do (#1725 item 20).
  const left = (el: Element) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().left;
  };
  expect(Math.abs((await card.getByRole("button", { name: "Further away by…" }).evaluate(left)) - (await card.locator(".ui-value-row", { hasText: "Position" }).first().evaluate(left)))).toBeLessThanOrEqual(1);
  await card.getByRole("button", { name: "Further away by…" }).click();
  await expect(card.getByRole("button", { name: "Use the placement" })).toBeVisible();
  await card.getByRole("button", { name: "Back · 57 cm farther ›" }).click();
  await expect(openView(page, "Build")).toBeVisible();
});

test("Wall: every choice's name has the same weight", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the list, desktop");
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(await portedDemo()));
  await openBuild(page);
  const row = ways(page).locator("details.ui-section").first();
  if ((await row.getAttribute("open")) === null) await row.locator("summary").click();
  await row.getByRole("button", { name: /^Wall:/ }).click();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-13-wall-${info.project.name}.png` });
  const rows = page.getByRole("menu", { name: "Wall" }).getByRole("menuitemradio");
  const n = await rows.count();
  expect(n).toBeGreaterThan(1);
  await expect(rows.locator(".ui-menu-item-label")).toHaveCount(n);
  const weights = await rows.locator(".ui-menu-item-label").evaluateAll((els) => els.map((e) => getComputedStyle(e).fontWeight));
  expect(new Set(weights).size).toBe(1);
});
