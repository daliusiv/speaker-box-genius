import { expect, test, type Locator, type Page } from "@playwright/test";
import { openBuild, openSystem, pickView, settled, start } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** The layout check of 16 Dec, the Driver group (#1725 items 5, 19, 21, 26, 27). */

const box = async (l: Locator) => (await l.boundingBox())!;

async function driverTab(page: Page) {
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  const card = page.locator("section.dv-card:visible").first();
  await card.waitFor();
  return card;
}

test("Edit T/S: 12 px above Box fit, and a number without a unit ends where the others do", async ({ page }) => {
  await start(page);
  const card = await driverTab(page);
  const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
  if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
  const editor = page.locator(".ts-editor:visible").first();
  await editor.waitFor();
  const last = await box(editor.locator(".ts-group").last().locator(".ui-compact").last());
  const fit = await box(editor.locator(".ui-value-row", { hasText: "Box fit" }));
  expect(Math.round(fit.y - last.y - last.height)).toBe(12);
  // A remark, not a worked-out value (#1725 item 24).
  await expect(editor.locator(".ui-value-row", { hasText: "Box fit" }).locator(".ui-value-row-value")).toHaveCSS("font-weight", "400");

  // Fs (Hz) over Qms (no unit), and Qts (no unit) over Sd (cm²): the number boxes end together.
  const end = async (label: string) => {
    const b = await box(editor.locator(".ui-compact").filter({ has: page.locator(".ui-compact-label", { hasText: new RegExp(`^${label}$`) }) }).locator("input"));
    return b.x + b.width;
  };
  expect(Math.abs((await end("Fs")) - (await end("Qms")))).toBeLessThan(0.5);
  expect(Math.abs((await end("Qts")) - (await end("Sd")))).toBeLessThan(0.5);
  expect(await card.count()).toBe(1);
});

test("Wiring: \"How wiring works\" is the app's fold row, closed until it's opened", async ({ page }) => {
  await start(page);
  const card = await driverTab(page);
  const wiring = card.locator("details.ui-section", { has: page.locator("summary", { hasText: /^\s*Wiring/ }) });
  if ((await wiring.getAttribute("open")) === null) await wiring.locator("summary").first().click();
  const row = wiring.getByRole("button", { name: "How wiring works" });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(wiring.getByText(/Wiring changes the impedance/)).toHaveCount(0);
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(wiring.getByText(/Wiring changes the impedance/)).toBeVisible();
  await expect(wiring.locator("details")).toHaveCount(0);
});

test("a way with no Boxes tab: its heading starts at the card's edge", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the heading shows from 768 px");
  await start(page, `/app/${TWO_WAY}`);
  await pickView(page, /Tweeter/);
  await settled(page);
  const title = page.locator("h2.panel-title");
  await expect(title).toHaveText("Tweeter · Driver");
  const card = await box(page.locator("section.dv-card:visible").first());
  const text = await title.evaluate((h) => {
    const r = document.createRange();
    r.selectNodeContents(h);
    return r.getBoundingClientRect().left;
  });
  expect(Math.abs(text - card.x)).toBeLessThan(1);
});

test("no cut or wrapped text: the Coil model field and Build's \"2 boxes · at volume\"", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "mid", newWay());
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  const card = await driverTab(page);
  const coil = card.locator("details.ui-section", { has: page.locator("summary", { hasText: "Coil & suspension" }) });
  if ((await coil.getAttribute("open")) === null) await coil.locator("summary").first().click();
  const model = coil.getByRole("button", { name: "Coil model: Le + L2/R2" });
  expect(await model.evaluate((b) => [b, ...b.querySelectorAll("*")].every((e) => e.scrollWidth <= e.clientWidth || e.clientWidth === 0))).toBe(true);
  await model.click();
  await expect(page.getByRole("menuitemradio", { name: /^Le \(\+ L2\/R2\)/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await openBuild(page);
  const value = page.locator(".ui-value-row", { hasText: "In the cabinet" }).locator(".ui-value-row-value").first();
  await expect(value).toContainText(/^2 boxes · /);
  expect(await value.evaluate((v) => {
    const range = document.createRange();
    range.selectNodeContents(v);
    return new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size;
  })).toBe(1);
});

test("System › Parts: a number and its unit stay on one line", async ({ page }) => {
  await start(page, `/app/${TWO_WAY}`);
  await openSystem(page, "Ways");
  await settled(page);
  await page.getByRole("button", { name: "Apply starting point" }).click();
  await page.getByRole("tab", { name: /^\s*Parts\s*$/ }).locator("visible=true").first().click();
  const stress = page.locator(".parts-stress").first();
  await stress.waitFor();
  expect((await page.locator(".parts-reaching, .parts-value, .parts-stress").allTextContents()).join(" ")).not.toMatch(/\d [kmµn]?[FHΩWVA](?![a-z])/);
});
