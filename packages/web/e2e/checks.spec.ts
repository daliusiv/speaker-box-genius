import { expect, test, type Page } from "@playwright/test";
import { buildView, hotDemo, openBuild, settled, start, pickView } from "./nav.ts";

test("a marker opens Checks on its issue; Ignore greys it, keeps it in the link, and the badge drops it", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "markers sit in the desktop summary table");
  await hotDemo(page);
  const badge = page.locator(".speaker-bar .ck-badge");
  await expect(badge).toHaveAttribute("data-tone", "over");
  const before = Number(await badge.locator(".n").textContent());
  expect(before).toBeGreaterThanOrEqual(4);

  await expect.poll(() => page.url()).toContain("#");
  const linkBefore = page.url();
  // The summary table's marker (the Port row's own marker on the box card opens the same issue, #1345 item 32).
  await page.getByRole("button", { name: "Port air too fast: show in Checks" }).first().click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const row = panel.locator(".ck-row.is-hit");
  await expect(row).toContainText("Port air too fast");
  await expect(row).toHaveClass(/is-open/);
  // The chuffing chip's sizing advice is in the issue now (#1345 Q1).
  await expect(row).toContainText(/(To stay under \d+ m\/s at this power: about|A bigger port, more ports or a larger flare radius brings it down)/);
  // One button per row, Accept is Ignore (#1345 item 53).
  await expect(row.locator(".ck-acts")).toHaveCSS("display", "grid");
  await row.getByRole("button", { name: "Ignore", exact: true }).click();

  await expect(badge.locator(".n")).toHaveText(String(before - 1));
  await expect(panel.locator(".ck-sub")).toContainText("Port air too fast");
  await expect(panel.locator(".ck-sub h3")).toContainText("Ignored");
  await expect(page.getByRole("button", { name: "Port air too fast (ignored): show in Checks" }).first()).toHaveAttribute("data-tone", "accepted");

  // The link carries it: opened in a new tab, it's still accepted.
  await expect.poll(() => page.url(), { timeout: 10_000 }).not.toBe(linkBefore);
  // The address is written a moment after the change, and may change once before it holds the
  // acceptance: open it again until it does.
  await expect(async () => {
    const tab = await page.context().newPage();
    try {
      await tab.goto(page.url());
      await tab.keyboard.press("Escape");
      await expect(tab.locator(".speaker-bar .ck-badge .n")).toHaveText(String(before - 1), { timeout: 2_000 });
    } finally {
      await tab.close();
    }
  }).toPass({ timeout: 15_000 });
  // Take back (the row stays open).
  await panel.getByRole("button", { name: "Take back" }).click();
  await expect(badge.locator(".n")).toHaveText(String(before));
});

test("an issue's button fixes it: the high-pass from Checks clears the below-the-floor issue", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the badge is in the speaker bar on desktop");
  await hotDemo(page);
  await page.locator(".speaker-bar .ck-badge").click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const row = panel.locator(".ck-row", { hasText: "Nothing protects the cone" });
  await row.locator(".ck-line").click();
  await row.getByRole("button", { name: /Add a 24 dB\/oct high-pass/ }).click();
  await expect(panel.locator(".ck-row", { hasText: "Nothing protects the cone" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

test("phones: the badge in the summary line opens Checks as a bottom sheet", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await hotDemo(page);
  const badge = page.locator(".summary-line .ck-badge");
  await expect(badge).toBeVisible();
  await expect(page.locator(".summary-line").getByRole("button", { name: "Checks: all OK" })).toHaveCount(0);
  await badge.click();
  const sheet = page.locator("dialog.ck-sheet[open]");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".ck-row", { hasText: "Cone past Xmax" })).toHaveCount(1);
  // The fix card tops the list and scrolls with it (8 Dec, Dalius in chat).
  await expect(sheet.locator(".ui-sheet-body .ck-body > .ck-fix")).toBeVisible();
  const box = await sheet.locator(".ck-line").first().boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("a port too long for its box: a marker on its check, and an issue in Checks (#801)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the Boxes panel sits beside the charts on desktop");
  await hotDemo(page);
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  const card = page.locator('#panel-boxes .bx-card[data-kind="vented"]');
  // The row's summary (its title now starts with the port's marker, #1345 item 32, which opens Checks).
  await card.locator("details.ui-section").filter({ has: page.locator(".ui-section-title", { hasText: /Port$/ }) }).first().locator(":scope > summary").click();
  const length = card.getByLabel("Length");
  await length.fill("150");
  await length.press("Enter");
  // Far longer than the box could hold even folded: red, with a port that fits one click away (#845).
  await expect(card.getByRole("button", { name: "Port can't fit in this box: show in Checks" })).toBeVisible();
  await page.locator(".speaker-bar .ck-badge").click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const row = panel.locator(".ck-row", { hasText: "Port can't fit in this box" });
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("data-tone", "over");
  await expect(panel.locator(".ck-group[data-section=cant]")).toContainText("Can't be built");
  await row.locator(".ck-line").click();
  await row.getByRole("button", { name: "Fit a port for this tuning" }).click();
  await expect(panel.locator(".ck-row", { hasText: "Port can't fit in this box" })).toHaveCount(0);
});

test("a two-way's tweeter: the piston model and its missing capacitor are issues, shown on System as one-line issue lines (#802)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  const { addWay } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const two = addWay(DEFAULT_STATE, "tweeter");
  if (typeof two === "string") throw new Error(two);
  await page.goto("/app/#" + encodeState(two.state));
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await pickView(page, "System");
  // A marker before the tweeter's Response row (#1345 item 6); its fixes are in Checks.
  const piston = page.locator(".ui-field", { hasText: "Response" }).getByRole("button", { name: "Piston model above 3 kHz: show in Checks" });
  await expect(piston).toBeVisible();
  await expect(page.locator(".ck-inline", { hasText: "Piston model above 3 kHz" })).toHaveCount(0);
  // A short window, so the opened row's fixes start below the list's fold unless the jump scrolls to the whole row.
  await page.setViewportSize({ width: 1280, height: 620 });
  await piston.click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  await expect(panel.locator(".ck-row.is-hit")).toContainText("Piston model above 3 kHz");
  await expect(panel.locator(".ck-row.is-hit").getByRole("button", { name: "Load FRD/ZMA…" })).toBeVisible();
  // Scrolled to the whole row, its fixes included, not just its title (8 Dec).
  await expect(panel.locator(".ck-row.is-hit .ck-acts .ui-button").last()).toBeInViewport();
  // No crossover parts yet: asked for once, in place of the missing-capacitor warning and full-range limits.
  await expect(panel.locator(".ck-row", { hasText: "Tweeter has no crossover yet" })).toHaveCount(1);
  await expect(panel.locator(".ck-row", { hasText: "no capacitor in line" })).toHaveCount(0);
});

test("boxes compared count once; a picked box gets one fix for the drive, applied and undone in one step (#845)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the badge is in the speaker bar on desktop");
  // Several full simulations (compare, pick, fix, undo): give slow runners room.
  test.setTimeout(60_000);
  await hotDemo(page);
  const badge = page.locator(".speaker-bar .ck-badge");
  await badge.click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const card = panel.locator(".ck-fix");
  // None picked: one row for the cone on all three boxes, and each box's clean drive.
  await expect(card).toHaveAttribute("data-kind", "compare");
  await expect(card.locator("tbody tr")).toHaveCount(3);
  const cone = panel.locator(".ck-row", { hasText: "Cone past Xmax" });
  await expect(cone).toHaveCount(1);
  // Each box as its own item (dot, name, value) on the row's second line; the value names the worst.
  await expect(cone.locator(".ck-line .ck-wbox")).toHaveCount(3);
  await expect(cone.locator(".ck-line .ck-wbox .ui-dot")).toHaveCount(3);
  await expect(cone.locator(".v")).toContainText(/^worst \d+ %$/);
  await expect(panel.getByRole("button", { name: /Lower the drive/ })).toHaveCount(0);
  await cone.locator(".ck-line").click();
  await cone.getByRole("button", { name: /^Use .+ in the speaker$/ }).click();
  // Picked: only that box counts; the others fold away.
  await expect(card).not.toHaveAttribute("data-kind", "compare");
  await expect(panel.getByRole("button", { name: /Other boxes/ })).toHaveAttribute("aria-expanded", "false");
  await expect(panel.locator(".ck-group[data-section=drive] .ck-row .s").first()).toContainText(/at \d+ Hz/);
  await expect(card).toHaveAttribute("data-kind", "fix", { timeout: 15_000 });
  await expect(card).not.toHaveAttribute("data-busy", "true", { timeout: 15_000 });
  const power = () => page.evaluate(() => location.hash);
  await expect.poll(power).toContain("#");
  const before = await power();
  await card.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(panel.locator(".ck-group[data-section=drive]")).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText(/High-pass at \d+ Hz|Drive /);
  await expect.poll(power, { timeout: 10_000 }).not.toBe(before);
  // One Undo takes the whole fix back, once the toast's guard against a double click (400 ms) has passed.
  await page.waitForTimeout(450);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect.poll(power, { timeout: 10_000 }).toBe(before);
  // The drive rows come back once the restored boxes are simulated again (slow on CI runners).
  await expect(panel.locator(".ck-group[data-section=drive] .ck-row")).not.toHaveCount(0, { timeout: 15_000 });
  // A marker on a box that isn't counted opens its row under Other boxes.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Port air too fast: show in Checks" }).first().click();
  await expect(panel.locator(".ck-row.is-hit")).toContainText("Port air too fast");
  await expect(panel.getByRole("button", { name: /Other boxes/ })).toHaveAttribute("aria-expanded", "true");
});

test("#900: Build's findings count the same before Build opens and in each of its views", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the badge is in the speaker bar on desktop");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { canonical, speakerDesign } = await import("../src/speaker.ts");
  // The cabinet built for the speaker's box (Build would link it on opening), too narrow for its driver: the cut list warns.
  const c = canonical(DEFAULT_STATE);
  const d = speakerDesign(c, c.speaker.ways[0]?.inSpeaker)!;
  const s = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: d.id, width_cm: 15, height_cm: 40 } };
  await page.goto("/app/#" + encodeState(s));
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  const count = page.locator(".speaker-bar .ck-badge .n");
  // Counted on the way's screen, before Build has ever been open.
  await expect(count).toHaveText(/^\d+$/);
  const before = await count.textContent();
  await page.locator(".speaker-bar .ck-badge").click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  await expect(panel.locator(".ck-row", { hasText: "driver cutout needs" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await openBuild(page);
  for (const view of ["Front", "3D", "Side"] as const) {
    await buildView(page, view);
    await expect(count).toHaveText(before!);
  }
  await pickView(page, 0);
  await settled(page);
  await expect(count).toHaveText(before!);
});

test("#1345 items 4 and 6: the crossover gap's fixes and the box-model-alone issue are in Checks; Cross at clears the gap", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the badge is in the speaker bar on desktop");
  const { readFileSync } = await import("node:fs");
  const hash = readFileSync(new URL("./surfaces.ts", import.meta.url), "utf8").match(/const TWO_WAY =\s*"([^"]+)"/)![1]!;
  await page.goto("/app/" + hash);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  // On System: a marker on the Crossover card's head and one before the woofer's Response (items 4, 6), no lines.
  await pickView(page, "System");
  await expect(page.locator(".ui-card-head").getByRole("button", { name: "Gap between the woofer and tweeter: show in Checks" })).toBeVisible();
  await expect(page.locator(".ui-field", { hasText: "Response" }).getByRole("button", { name: "Box model alone above 533 Hz: show in Checks" })).toBeVisible();
  await expect(page.locator(".ck-inline", { hasText: "Gap between" })).toHaveCount(0);
  await expect(page.getByText("Box model alone above 533 Hz: load the maker's FRD to finish.")).toHaveCount(0);
  await page.locator(".speaker-bar .ck-badge").click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const model = panel.locator(".ck-row", { hasText: "Box model alone above 533 Hz" });
  await model.locator(".ck-line").click();
  await expect(model.getByRole("button", { name: "Load FRD/ZMA…" })).toBeVisible();
  await expect(model.getByRole("button", { name: "Trace from the datasheet…" })).toBeVisible();
  const gap = panel.locator(".ck-row", { hasText: "Gap between the woofer and tweeter" });
  await gap.locator(".ck-line").click();
  await expect(gap.getByRole("button", { name: "Load the Woofer's FRD" })).toBeVisible();
  await gap.getByRole("button", { name: "Cross at 1.5 kHz" }).click();
  await expect(page.getByLabel("Crossover point")).toHaveValue(/1[,.]?5|1500/);
  await expect(panel.locator(".ck-row", { hasText: "Gap between the woofer and tweeter" })).toHaveCount(0);
});

test("a hard load's Show the impedance brings System's impedance chart into view (8 Dec)", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  let s = DEFAULT_STATE;
  for (const role of ["mid", "tweeter"] as const) {
    const r = addWay(s, role, newWay());
    if (typeof r === "string") throw new Error(r);
    s = r.state;
  }
  await start(page, "/app/#" + encodeState(s));
  await settled(page);
  // From the woofer's screens: the Show opens System on its impedance chart.
  await page.locator(".ck-badge").locator("visible=true").first().click();
  const panel = page.locator("aside.ck-panel, dialog.ck-sheet").locator("visible=true").first();
  const row = panel.locator('.ck-row[data-issue="hard_load"]');
  await row.locator(".ck-line").click();
  await row.getByRole("button", { name: "Show the impedance" }).click();
  await expect(page.locator('figure[data-chart="system-z"]')).toBeInViewport();
});

test("Fit a port for this tuning on another way's box changes that way's port, not the open way's (#1468, from #1507 nit 1)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the badge is in the speaker bar on desktop");
  const { addWay, setWayDesign, viewOf } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, decodeStateAny, encodeState } = await import("../src/state.ts");
  // A two-way whose tweeter has a ported box with a port far too long for it; the woofer is open.
  const two = addWay(DEFAULT_STATE, "tweeter");
  if (typeof two === "string") throw new Error(two);
  const ported = viewOf(two.state, 1).designs.find((d) => d.kind === "vented")!;
  const st = setWayDesign(two.state, 1, ported.id, { length_cm: 150 });
  const woofersBefore = JSON.stringify(viewOf(st, 0).designs);
  await start(page, "/app/#" + encodeState(st));
  await pickView(page, /Woofer/);

  await page.locator(".speaker-bar .ck-badge").click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const row = panel.locator(".ck-row", { hasText: "Port can't fit in this box" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Tweeter");
  // The list re-renders while the ways' sims land: open the row until its fix shows.
  const fit = row.getByRole("button", { name: "Fit a port for this tuning" });
  await expect(async () => {
    if (!(await fit.isVisible())) await row.locator(".ck-line").click({ timeout: 2_000 });
    await expect(fit).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await fit.click();
  await expect(panel.locator(".ck-row", { hasText: "Port can't fit in this box" })).toHaveCount(0);

  // The tweeter's port is the one refitted (a port that fits, for the same tuning); the woofer's boxes are as they were.
  const port = (d: unknown) => {
    const v = d as Record<string, unknown> | undefined;
    return JSON.stringify(v && ["shape", "diameter_cm", "slotWidth_cm", "slotHeight_cm", "length_cm", "count", "bend"].map((k) => v[k]));
  };
  const linked = async () => (await decodeStateAny(new URL(page.url()).hash))!;
  const before = port(viewOf(st, 1).designs.find((d) => d.id === ported.id));
  await expect.poll(async () => port(viewOf(await linked(), 1).designs.find((d) => d.id === ported.id)), { timeout: 10_000 }).not.toBe(before);
  expect(JSON.stringify(viewOf(await linked(), 0).designs)).toBe(woofersBefore);
});
