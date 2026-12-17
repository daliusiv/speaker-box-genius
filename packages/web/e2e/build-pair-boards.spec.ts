import { expect, test, type Page } from "@playwright/test";
import { openBuild, start } from "./nav.ts";

/** #1151: line, open-baffle and infinite-baffle builds have Speakers on their Box card; the board cut lists count for both. */
async function buildOf(page: Page, kind: "line" | "ob" | "ib", patch: Record<string, unknown>) {
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign(kind, []), id: "b", ...patch };
  let st = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  st = { ...st, speaker: { ...st.speaker, ways: st.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "b" } : w)) } };
  await start(page, "/app/#" + encodeState(st));
  await openBuild(page);
  await page.locator("#panel-build .ui-card").first().waitFor();
}

const boxCard = (page: Page) => page.locator("#panel-build .ui-card").filter({ has: page.locator("h2.ui-card-title", { hasText: /^Box$/ }) }).first();
const qtys = async (page: Page) => {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  if (await tab.isVisible().catch(() => false)) await tab.click();
  const cut = page.locator(".ui-card").filter({ has: page.locator("h2.ui-card-title", { hasText: /^Cut list$/ }) }).locator("visible=true").first();
  const cells = cut.locator("table.cut-table tbody td.num:nth-child(2)");
  await cells.first().waitFor(); // allTextContents() doesn't wait for the list to be drawn
  return cells.allTextContents();
};
const pair = async (page: Page) => {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Cabinet/ });
  if (await tab.isVisible().catch(() => false)) await tab.click();
  await boxCard(page).getByRole("radio", { name: "2", exact: true }).click();
};

for (const [kind, patch] of [["ob", { frame: "h", depth_cm: 30 }], ["ib", {}]] as const) {
  test(`${kind}: Speakers 2 doubles the board cut list`, async ({ page }) => {
    test.setTimeout(90_000);
    await buildOf(page, kind, patch);
    await expect(boxCard(page).getByRole("radio", { name: "1", exact: true })).toBeChecked();
    const one = await qtys(page);
    expect(one.length).toBeGreaterThan(0);
    await pair(page);
    await expect.poll(() => qtys(page)).toEqual(one.map((q) => String(Number(q) * 2)));
  });
}

test("line: Speakers on the Box card doubles the cut list", async ({ page }) => {
  test.setTimeout(90_000);
  await buildOf(page, "line", { fold: { width_cm: 30, folds: 2 } });
  await expect(boxCard(page).getByRole("radio", { name: "1", exact: true })).toBeChecked();
  const one = await qtys(page);
  expect(one.length).toBeGreaterThan(0);
  await pair(page);
  await expect.poll(() => qtys(page)).toEqual(one.map((q) => String(Number(q) * 2)));
});
