import type { Page } from "@playwright/test";
import { isPhone, open, speakerTab, test, TWO_WAY } from "./kit.ts";

/** #810 "Laptop checks: box and Build features (29 Nov)": desktop only, as the issue asks. */
test.beforeEach(({ page }) => test.skip(isPhone(page), "laptop checks"));

const item = (s: string) => `#810: ${s}`;
const card = (page: Page, kind: string) => page.locator(`#panel-boxes .bx-card[data-kind="${kind}"]`);

async function boxes(page: Page) {
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  await page.locator("#panel-boxes .bx-card").first().waitFor();
}

test("drive, 2.83 V reference and System's Box row", async ({ page, walk }) => {
  await open(page, TWO_WAY);
  await speakerTab(page, "System");
  const bar = page.locator(".drive-bar").locator("visible=true").first();
  await walk.step("System drive bar", "Drive bar at 1 W with Your drive / 2.83 V; the Response chart says 1 W on the listening axis; each way card shows its Box", { item: item("System's drive bar and the 2.83 V reference view") });
  await bar.getByRole("radiogroup", { name: "Charts at" }).getByRole("radio", { name: "2.83 V" }).click();
  await walk.step("2.83 V reference", "The bar says the charts are at 2.83 V and Xmax warnings use your drive (1 W); no slider; Response says 2.83 V reference", { item: item("System's drive bar and the 2.83 V reference view") });
  await bar.getByRole("button", { name: "Change" }).click();
  await speakerTab(page, /Tweeter/);
  await walk.step("Tweeter tab in watts", "The tweeter's own tab has its drive in watts (W selected), the same drive as the speaker", { item: item("a two-way's tweeter tab in watts") });
});

test("Boxes: Size all goals, Vb keeps the tuning, below-20 Hz peaks", async ({ page, walk }) => {
  await open(page);
  await boxes(page);
  await page.locator("#panel-boxes .bx-top").getByRole("button", { name: /Size all/ }).click();
  await walk.step("Size all menu", "Menu with Balanced, Compact, Deep and To a tuning…, each with a short explanation", { item: item("Size all: goals") });
  await page.getByRole("menuitem", { name: /^To a tuning…/ }).click();
  await walk.step("To a tuning", "A row to type a tuning in Hz and a Size to … button, clearly tied to the ported and PR boxes", { item: item("Size all: … To a tuning…") });
  await page.keyboard.press("Escape");

  const ported = card(page, "vented");
  await ported.getByText("Port", { exact: true }).click();
  const vb = ported.getByLabel("Vb");
  await vb.fill("45");
  await vb.press("Enter");
  await walk.step("Vb 45 L keeps Fb", "Ported card: Vb 45, Fb unchanged, a hint 'Port re-cut … cm → … cm to keep … Hz'", { item: item("Vb edit keeps the tuning; the Fb field"), of: ported });

  await page.getByRole("button", { name: /^Show at the rated/ }).locator("visible=true").first().click();
  await walk.step("Rated power, below 20 Hz", "At 250 W: Checks badge in the bar; the excursion summary shows a 'mm below 20 Hz' peak line for the boxes with no high-pass", { item: item("The below-20 Hz peaks notice") });
  await page.locator(".speaker-bar .ck-badge").click();
  await walk.step("Checks panel", "Checks lists 'Nothing protects the cone below 20 Hz' with a one-tap subsonic high-pass; rows readable, red/amber markers sensible");
});

test("Load another driver: Boxes are still sized for…", async ({ page, walk }) => {
  await open(page);
  await page.getByRole("tab", { name: /^Driver/ }).first().click();
  await page.locator("#panel-driver .ui-field-button").first().click();
  const db = page.getByRole("dialog", { name: "Driver database" });
  await db.locator("tbody tr").first().waitFor();
  await db.getByRole("searchbox").fill("DSA175");
  // A tap within ~400 ms of opening is ignored (double-tap guard): wait as a person would.
  await page.waitForTimeout(600);
  await db.locator("tbody tr").first().click();
  await db.waitFor({ state: "hidden" });
  await walk.step("New driver loaded", "A toast or line offers to size the boxes for the new driver", { item: item("Load another driver: the Boxes line") });
  await boxes(page);
  await walk.step("Boxes still sized for…", "Boxes tab: 'Boxes are still sized for <old driver>' with Size all", { item: item("Load another driver: the Boxes line") });
  await page.locator("#panel-boxes").getByRole("button", { name: /Size all/ }).first().click();
  const balanced = page.getByRole("menuitem", { name: /^Balanced/ });
  if (await balanced.count()) await balanced.click();
  await walk.step("After Size all", "The 'still sized for' line is gone; boxes resized for the new driver", { item: item("Load another driver: … gone once sized") });
});

test("Build: Built for, views, cut list, 3D", async ({ page, walk }) => {
  await open(page);
  await speakerTab(page, "Build");
  await page.locator("#panel-build .ui-card").first().waitFor();
  await walk.step("Build", "Build with the Ways + Box side panel, Front | Side views, the box in the speaker named; nothing overlaps", { item: item("Build's \"Built for\""), full: true });
  const three = page.locator(".build-views .ui-card").getByRole("radio", { name: "3D", exact: true }).first();
  if (await three.count()) {
    await three.click();
    await page.waitForTimeout(1500);
    await walk.step("3D", "3D view of the cabinet (may be blank headless; a blank canvas here is not a finding on its own)", { item: item("3D: slot port wall") });
  }
});

test("System: room / cabin gain in the response", async ({ page, walk }) => {
  await open(page);
  await speakerTab(page, "System");
  await page.getByRole("tab", { name: /^\s*Settings\s*$/ }).locator("visible=true").first().click().catch(() => {});
  await walk.step("System settings", "Listening / room settings visible, with room or cabin gain", { item: item("System's response includes room / cabin gain"), full: true });
});
