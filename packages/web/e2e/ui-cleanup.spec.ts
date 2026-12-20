import { expect, test, type Page } from "@playwright/test";
import { openBuild, settled, systemChart, pickView, waySwitch } from "./nav.ts";

/**
 * UI rules from the 28 Nov UI audit, checked on the screens they broke on (rules-ui: tap areas, one
 * primary, no clipped text, text sizes). A two-way speaker (the demo woofer + a tweeter) from a share link,
 * so no database is needed.
 */
const THREE_WAY = "#z=pZPNjpswFIVfJbprx7WNyUy8y2S66Gb6M4suqgoZcBJrADO2AxlFvHtlSICJqlZqd8b3-Pr4foczNCA4gtzqRtkHK6scBHw8ybIu1GJzzLUBBLVplQVBEaRytysUiDOYCoS3R9UhaExxLPvNVuf-kGQlCE7xCsFB6f3B9xsxQ5Cr-lpe4XsEuZal8srOTnhTfx-bsGHjcTwWUcy60MfpfeVA_DiDDoZzCghedG_eKVmoHBBUMpiC5-G7Q1ctm7SNqvxc-8VY_04bTdraznTSOd2ohZW5lt5YB91PBK5W8iUM6gytfJvZa4M9a8LgoDVmp-x0RRtNtVIHL9lBlqmyn6rh5KRkk9K3Kgyuv9b4g7LDbQPGp8vDHxabzByd15lbPD_QeLvZRmTJ4Rb3XDgWP1u918GCS5fyWv3gUhpnMru08S68dedARAzHCF5LB4LjFUXwqhwIgiOO4NUPS4qgkS4pQDCCGQKrQESYInB5kpUMxD1DUJYu2YOgFEcI0qJv1yEoVFIeQhfKEJxKeUrKkCkEtUpaEDH5t1AgaNJgKMYcQW2VUx4EfPXZguA7cteP93fpputgb5ZuxsNDpnwziu9u8j2ceZfv8Jh3-aY8jHEA8KhdHbwRzKIuhOBPcNn62-Nmu9wS8t-A2drmMltm11YT5BUhF8Ys8LsgXo-EV3wkTDBhhPML5AnxOvzjF8YE83hgzDCfMybxjDHBbMRMyd8463Ri_GQWqTndMLydLaFdEBTaeVXpat9rtPOyylQSQCI49WiqY1EgeBvXXdf9Ag";
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

async function open(page: Page, hash = "") {
  await page.goto("/app/" + hash);
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
}

async function system(page: Page) {
  await open(page, TWO_WAY);
  await pickView(page, "System");
  await settled(page);
  // Phones open on the charts: the Ways panel is a tab of its own.
  const ways = page.locator(".phone-tabs").getByRole("tab", { name: /Ways/ });
  if (await ways.isVisible()) await ways.click();
  await page.locator(".xo-way .ui-card-head").first().waitFor();
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
}

/** Every visible match of `selector` must take a tap 21 px above and below its middle (44 px tap area). */
async function tapMisses(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll(sel)) {
      if (!el.checkVisibility()) continue;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !el.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!el.contains(hit) && !shared)) out.push(`${el.className} "${el.textContent?.trim().slice(0, 24)}" ${dy}: ${hit?.className}`);
      }
    }
    return out;
  }, selector);
}

test("System view: small buttons and chips take taps across 44 px on a phone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await system(page);
  expect(await tapMisses(page, ".system-panel .ui-button[data-size=sm], .system-panel button.ui-chip")).toEqual([]);
});

test("Notices: a warning's text stays in the body colour; its buttons sit in one row under it", async ({ page }) => {
  // System's warnings are Checks lines now (#798), so the warning notice is checked in the kit catalogue.
  await page.goto("/ui/");
  await page.evaluate(() => document.fonts.ready);
  const notice = page.locator(".ui-notice[data-tone=warn]").first();
  await expect(notice).toBeVisible();
  const { text, fg } = await notice.evaluate((n) => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = "var(--fg)";
    const fg = getComputedStyle(probe).color;
    probe.remove();
    return { text: getComputedStyle(n).color, fg };
  });
  expect(text).toBe(fg);
  const buttonsOutsideRow = async () => {
    for (const n of await page.locator(".ui-notice").all()) {
      expect(await n.locator(":scope > div:not(.ui-notice-actions) .ui-button").count()).toBe(0);
    }
  };
  await buttonsOutsideRow();
  await system(page);
  await buttonsOutsideRow();
});

test("Header: kit buttons, one height, and Share is not a second primary", async ({ page }, info) => {
  await system(page);
  const heights = await page.locator("header.top .top-actions .ui-button:visible").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(heights.length).toBeGreaterThanOrEqual(info.project.name === "phone" ? 3 : 5);
  expect(new Set(heights)).toEqual(new Set([info.project.name === "phone" ? 34 : 29]));
  const primaries = await page.locator('.ui-button[data-variant="primary"]:visible, button.share-button[data-variant="primary"]').count();
  expect(primaries).toBeLessThanOrEqual(1);
  await expect(page.locator("header .share-button")).toHaveAttribute("data-variant", "secondary");
});

test("Phone: header, status strip, summary line and toast take taps across 44 px", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await open(page);
  expect(await tapMisses(page, "header.top .ui-button, nav.phone-nav .way-switch .ui-button, button.summary-fold, .summary-ok")).toEqual([]);
  await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  expect(await tapMisses(page, ".status-strip button.strip-box")).toEqual([]);
  await open(page, TWO_WAY);
  const toast = page.locator(".toast");
  if (await toast.isVisible()) expect(await tapMisses(page, ".toast .ui-button")).toEqual([]);
});

test("Charts: negative ticks use the typographic minus; text is at least 12 px", async ({ page }) => {
  await open(page);
  const ticks = await page.locator('figure[data-chart="response"] svg text.tick').allTextContents();
  expect(ticks.some((t) => t.startsWith("−"))).toBe(true);
  expect(ticks.filter((t) => t.startsWith("-"))).toEqual([]);
  const small = await page.locator(".legend-sub:visible, .phone-tabs [role=tab]:visible").evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((s) => s < 12));
  expect(small).toEqual([]);
});

test("System › Response: the on/offs are one joined pill of toggles, on one line on a phone; the impedance chart's Phase is a toggle chip too (#1417)", async ({ page }) => {
  await system(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await systemChart(page, "Response");
  const chips = page.locator('figure[data-chart="system-spl"] .ui-segmented button');
  await expect(chips).toHaveText(["Phase", "Reverse nulls", "Targets"]);
  const nulls = chips.filter({ hasText: "Reverse nulls" });
  await expect(nulls).toHaveAttribute("aria-pressed", "false");
  await nulls.click();
  await expect(nulls).toHaveAttribute("aria-pressed", "true");
  // One line on a phone.
  const tops = await chips.evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))]);
  expect(tops).toHaveLength(1);
  await systemChart(page, "Impedance");
  const zPhase = page.locator('figure[data-chart="system-z"] .xo-chart-chips .ui-chip');
  await expect(zPhase).toHaveText(["Phase"]);
  await zPhase.click();
  await expect(zPhase).toHaveAttribute("aria-pressed", "true");
});

test("System › Response: Reverse nulls draws one flipped-sum curve per pair; off, none (#1125)", async ({ page }) => {
  await system(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  const fig = page.locator('figure[data-chart="system-spl"]');
  const paths = fig.locator("svg path[stroke-dasharray]");
  const reversed = fig.locator('svg path[stroke-dasharray="8 4"]');
  await expect(reversed).toHaveCount(0);
  // The chart fills in as the speaker's sim finishes (slow on CI runners): count once it has settled.
  let before = -1;
  await expect
    .poll(async () => {
      const n = (await fig.locator("svg path").count()) > 0 ? await paths.count() : -1;
      const settled = n >= 0 && n === before;
      before = n;
      return settled;
    }, { intervals: [500], timeout: 15_000 })
    .toBe(true);
  const nulls = fig.locator(".ui-segmented button").filter({ hasText: "Reverse nulls" });
  await nulls.click();
  await expect(reversed).toHaveCount(1);
  expect(await paths.count()).toBe(before + 1);
  await nulls.click();
  await expect(reversed).toHaveCount(0);
  expect(await paths.count()).toBe(before);
});

test("System: Phase, Reverse nulls and the impedance Phase stay on after a visit to Build (#1122)", async ({ page }) => {
  await system(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await systemChart(page, "Response");
  const chips = page.locator('figure[data-chart="system-spl"] .ui-segmented button');
  const phase = chips.filter({ hasText: /^\s*Phase\s*$/ });
  const nulls = chips.filter({ hasText: "Reverse nulls" });
  const zPhase = page.locator('figure[data-chart="system-z"] .xo-chart-chips .ui-chip').filter({ hasText: "Phase" });
  await phase.click();
  await nulls.click();
  await systemChart(page, "Impedance");
  await zPhase.click();
  await systemChart(page, "Response");
  await expect(page.locator(".xo-nulls")).toBeVisible();
  await openBuild(page);
  await pickView(page, "System");
  await settled(page);
  if (await charts.isVisible()) await charts.click();
  await systemChart(page, "Response");
  await expect(phase).toHaveAttribute("aria-pressed", "true");
  await expect(nulls).toHaveAttribute("aria-pressed", "true");
  await systemChart(page, "Impedance");
  await expect(zPhase).toHaveAttribute("aria-pressed", "true");
  await systemChart(page, "Response");
  await expect(page.locator(".xo-nulls")).toBeVisible();
});

test("System › Response legend: a dashed curve's row has a short line swatch and its name (#1016)", async ({ page }) => {
  await system(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  const fig = page.locator('figure[data-chart="system-spl"]');
  await fig.locator(".ui-segmented button").filter({ hasText: "Targets" }).click();
  // The table under the plot shows on phones; desktops read it from the hover box.
  test.skip(!(await fig.locator(".legend-below .legend").isVisible()), "legend table not shown at this width");
  const lines = fig.locator(".legend-below .legend .legend-swatch.line");
  expect(await lines.count()).toBeGreaterThan(0);
  const widths = await lines.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(widths.every((w) => w <= 20), `${widths}`).toBe(true);
  const names = await fig.locator(".legend-below .legend tbody th .legend-label").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(names.every((w) => w > 20), `${names}`).toBe(true);
});

test("Warnings are kit Notices, not bare amber paragraphs", async ({ page }) => {
  await open(page);
  for (const tab of ["Driver", "Boxes", "Build"]) {
    if (tab === "Build") await openBuild(page);
    else await page.getByRole("tab", { name: new RegExp(tab) }).first().click();
    await page.evaluate(() => document.querySelectorAll("[role=tabpanel]:not([hidden]) details:not([open]) > summary").forEach((s) => (s as HTMLElement).click()));
    expect(await page.locator("[role=tabpanel]:not([hidden]) p.warn, [role=tabpanel]:not([hidden]) .conflicts").count()).toBe(0);
  }
});

test("Build › Cut list sheets: piece names are at least 12 px on screen", async ({ page }) => {
  await open(page);
  await openBuild(page);
  const cut = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  if (await cut.isVisible()) await cut.click();
  const sheet = page.locator(".build-sheets").first();
  await expect(sheet.locator("svg.sheet-svg").first()).toBeVisible();
  const heights = await sheet.locator("svg text.sheet-label").evaluateAll((els) =>
    els.map((t) => {
      const svg = (t as SVGTextElement).ownerSVGElement!;
      return parseFloat(getComputedStyle(t).fontSize) * (svg.clientWidth / svg.viewBox.baseVal.width);
    }),
  );
  expect(heights.length).toBeGreaterThan(0);
  expect(heights.filter((h) => h < 11.9)).toEqual([]);
});

/** Open one of the app's windows from the header or the menu, return its dialog. */
async function openWindow(page: Page, which: "Share" | "Open / Import" | "Save & Export" | "New project") {
  const phone = (page.viewportSize()?.width ?? 1280) < 768;
  if (which === "Share" && !phone) await page.locator("header .share-button").click();
  else if (which === "New project" && !phone) await page.locator("header .new-btn").click();
  else {
    await page.locator("header").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: new RegExp(which === "Share" ? "^Share" : which.replace("/", "\\/")) }).click();
  }
  const d = page.locator("dialog[open]").last();
  await expect(d).toBeVisible();
  return d;
}

test("Windows: one title size and the kit close button everywhere", async ({ page }, info) => {
  await open(page);
  const sizes = new Set<string>();
  for (const w of ["Share", "Open / Import", "Save & Export"] as const) {
    const d = await openWindow(page, w);
    sizes.add(await d.locator("h2").first().evaluate((h) => getComputedStyle(h).fontSize));
    const close = d.getByRole("button", { name: "Close", exact: true });
    await expect(close).toHaveClass(/ui-button/);
    if (info.project.name === "phone") expect(await tapMisses(page, "dialog[open] .ui-button[aria-label=Close]")).toEqual([]);
    await close.click();
    await expect(d).toBeHidden();
  }
  expect([...sizes]).toEqual(["18px"]);
});

test("Save & Export: on wide screens the download is a compact button at the end", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "wide screens");
  await open(page);
  const d = await openWindow(page, "Save & Export");
  const box = (await d.locator(".ui-sheet-foot .ui-button").first().boundingBox())!;
  const foot = (await d.locator(".ui-sheet-foot").boundingBox())!;
  expect(Math.round(box.height)).toBe(29);
  expect(box.width).toBeLessThan(foot.width / 2);
});

test("Save & Export on a phone: the format pills take taps across 44 px (#262)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones");
  await open(page);
  await openWindow(page, "Save & Export");
  expect(await tapMisses(page, "dialog[open] button.ui-rail-item")).toEqual([]);
});

test("M1 phone header: Undo · Redo · Menu; New and Share in the Menu; no Share card after the charts", async ({ page }, info) => {
  await open(page, THREE_WAY);
  const header = page.locator("header.top");
  if (info.project.name !== "phone") {
    await expect(header.locator(".share-button")).toBeVisible();
    return;
  }
  const visible = await header.locator("button:visible:not(.brand)").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
  expect(visible).toEqual(["Undo", "Redo", "Menu"]);
  await expect(header.locator("h1")).toBeVisible();
  await header.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("menuitem", { name: /New project/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /^Share/ }).click();
  const share = page.getByRole("dialog", { name: "Share design" });
  await expect(share).toBeVisible();
  await share.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Share this design" })).toHaveCount(0);
  // The card itself, so a renamed button can't hide it.
  await expect(page.locator(".share-card")).toHaveCount(0);
});

test("M2: the way's box is picked on its box cards; a one-panel way has a title, no tab row", async ({ page }, info) => {
  await open(page, THREE_WAY);
  const phone = info.project.name === "phone";
  // No box picker in the Speaker bar (on a phone: in the way switcher's menu).
  if (phone) {
    await waySwitch(page).click();
    await expect(page.locator(".way-switch .ui-menu-list")).toBeVisible();
    await expect(page.locator(".way-switch .way-box-menu")).toHaveCount(0);
    await page.keyboard.press("Escape");
  } else await expect(page.locator("nav.speaker-bar .way-box-menu")).toHaveCount(0);
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  await expect(page.locator("section.ui-card:visible").filter({ has: page.locator(".in-speaker") })).toHaveCount(0);
  const ported = page.locator(".bx-card:visible").filter({ has: page.locator('input[value="Ported"]') });
  await ported.getByRole("button", { name: "Use this box in the speaker" }).click();
  await expect(ported.locator(".ui-card-head").getByText("In the speaker", { exact: true })).toBeVisible();
  // The way's chip says which box it is.
  if (!phone) await expect(page.locator("nav.speaker-bar").getByRole("tab").first()).toContainText("Ported 60 L");
  if (phone) return;
  await pickView(page, "Tweeter");
  await expect(page.getByRole("heading", { name: "Tweeter · Driver" })).toBeVisible();
  await expect(page.locator(".panel .desktop-tabs:visible")).toHaveCount(0);
});

test("M3: desktop layout from 768 px with a 320 px panel", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "viewport set here");
  await page.setViewportSize({ width: 768, height: 1024 });
  await open(page, THREE_WAY);
  await expect(page.locator(".layout > .panel")).toBeVisible();
  await expect(page.locator(".phone-tabs")).toBeHidden();
  expect(await page.locator(".layout").evaluate((l) => getComputedStyle(l).gridTemplateColumns.split(" ")[0])).toBe("320px");
  await page.setViewportSize({ width: 767, height: 1024 });
  await expect(page.locator(".phone-tabs")).toBeVisible();
});

test("M4 + M5 phone: toast actions in a row above the nav; window actions pinned at the bottom", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  // Sizing a 3-way's boxes and opening two windows takes 10–20 s on a loaded runner (#1203): three
  // times the usual budget, and the toast is waited for as long as the sizing takes.
  test.slow();
  await open(page, THREE_WAY);
  await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  await page.getByRole("button", { name: /Size all/ }).first().click();
  await page.getByRole("menuitem", { name: /^Balanced/ }).click();
  const toast = page.locator(".toast");
  await expect(toast.locator(".toast-actions").getByRole("button", { name: "Undo" })).toBeVisible({ timeout: 30_000 });
  // Right after Undo shows, a read of the toast's box sometimes comes back empty (2–3 runs in 10
  // locally: the toast is not on the page for a moment, cause not traced): measure until one read
  // has both boxes (#1203).
  await expect(async () => {
    const [t, nav] = await Promise.all([toast.boundingBox(), page.locator(".phone-tabs").boundingBox()]);
    expect(t).not.toBeNull();
    expect(nav).not.toBeNull();
    expect(t!.y + t!.height).toBeLessThanOrEqual(nav!.y);
    expect(t!.width).toBeGreaterThan(360);
  }).toPass({ timeout: 10_000 });
  await toast.getByRole("button", { name: "Dismiss" }).click();
  for (const [item, action] of [[/^Share/, "Copy link"], [/^Open/, "Choose a file"]] as const) {
    await page.locator("header").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: item }).click();
    const d = page.locator("dialog[open]").last();
    const btn = d.getByRole("button", { name: action });
    await expect(btn).toHaveCount(1);
    const [b, box] = await Promise.all([btn.boundingBox(), d.boundingBox()]);
    expect(box!.y + box!.height - (b!.y + b!.height)).toBeLessThan(80);
    await d.getByRole("button", { name: "Close", exact: true }).click();
  }
});

test("M6: Build views in one card (Front · Side · 3D); 3D controls are kit rows", async ({ page }) => {
  await open(page, THREE_WAY);
  await pickView(page, "Build");
  const views = page.locator(".build-views .ui-card");
  await expect(views).toHaveCount(1);
  await expect(views.locator(".build-front")).toBeVisible();
  await views.getByRole("radio", { name: "3D" }).click();
  await expect(views.locator(".box3d")).toBeVisible();
  const controls = views.locator(".box3d-controls");
  await expect(controls.getByRole("radiogroup", { name: "Angle" })).toBeVisible();
  await expect(controls.getByRole("switch")).toBeVisible();
  await expect(controls.getByRole("button", { name: "Reset view" })).toBeVisible();
  await expect(controls.locator("input[type=range]")).toBeVisible();
});

test("M7 / #1345 item 50: the port's notes are one stack of notices at the foot of the Port fold; one opens to its explanation and fix", async ({ page }, info) => {
  await open(page, THREE_WAY);
  if (info.project.name === "phone") await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  const card = page.locator(".bx-card[data-kind=vented]");
  await card.locator("summary").filter({ hasText: "Port" }).click();
  const note = card.locator(".port-notes .ui-notice-fold", { hasText: /Pipe resonance/ });
  await expect(note).toBeVisible();
  // Below Position, the fold's last field.
  const prev = await card.locator(".port-notes").evaluate((n) => n.previousElementSibling?.querySelector(".ui-field-label")?.textContent ?? n.previousElementSibling?.className);
  expect(prev).toBeTruthy();
  await note.getByRole("button", { name: /Pipe resonance/ }).click();
  await expect(note).toContainText("The port is also a pipe open at both ends");
  // 4 px between the line and its explanation, the paragraph's own margin left out (#1775).
  const gap = await note.evaluate((n) => n.querySelector(".ui-notice-fold-more p")!.getBoundingClientRect().top - n.querySelector(".ui-notice-fold-head")!.getBoundingClientRect().bottom);
  expect(gap).toBeCloseTo(4, 0);
});

test("Every window is the kit Sheet (no legacy dialog.sheet left)", async ({ page }) => {
  await open(page, THREE_WAY);
  for (const w of ["Share", "Open / Import", "Save & Export"] as const) {
    const d = await openWindow(page, w);
    await expect(d).toHaveClass(/ui-sheet/);
    await d.getByRole("button", { name: "Close", exact: true }).click();
  }
  expect(await page.locator("dialog.sheet").count()).toBe(0);
});

test("Chart axis labels are at least 12 px and never overlap", async ({ page }) => {
  await open(page, THREE_WAY);
  const fig = page.locator('figure[data-chart="response"]').first();
  const boxes = await fig.locator("svg text.tick").evaluateAll((els) =>
    els.filter((e) => e.checkVisibility()).map((e) => {
      const r = e.getBoundingClientRect();
      return { t: e.textContent, x: r.x, y: r.y, w: r.width, h: r.height, fs: parseFloat(getComputedStyle(e).fontSize) * ((e as SVGTextElement).getScreenCTM()?.a ?? 1) };
    }),
  );
  expect(boxes.filter((b) => b.fs < 11.9).map((b) => `${b.t} ${b.fs.toFixed(1)}`)).toEqual([]);
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) overlaps.push(`${a.t} / ${b.t}`);
    }
  expect(overlaps).toEqual([]);
});

test("EQ edit: the Limits ribbon's name is 12 px, inside the chart, and doesn't overlap its key", async ({ page }) => {
  await open(page);
  const fig = page.locator('figure[data-chart="response"]').first();
  await fig.getByRole("button", { name: /^Edit/ }).first().click();
  const label = fig.locator("text.ribbon-label");
  await expect(label).toHaveText("Limits");
  const r = await label.evaluate((e) => {
    const b = e.getBoundingClientRect();
    const f = e.closest("figure")!.getBoundingClientRect();
    const keys = [...e.parentElement!.querySelectorAll("text.tick:not(.ribbon-label)")].map((k) => k.getBoundingClientRect());
    return {
      fs: Math.round(parseFloat(getComputedStyle(e).fontSize) * ((e as SVGTextElement).getScreenCTM()?.a ?? 1)),
      inside: b.left >= f.left && b.right <= f.right,
      overlaps: keys.filter((k) => k.left < b.right && b.left < k.right && k.top < b.bottom && b.top < k.bottom).length,
    };
  });
  expect(r).toEqual({ fs: 12, inside: true, overlaps: 0 });
});

test("#1114: a plain wheel over the 3D view scrolls the page; Ctrl + wheel zooms the model instead", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "mouse wheel: desktop only");
  await open(page, THREE_WAY);
  await pickView(page, "Build");
  const views = page.locator(".build-views .ui-card");
  await views.getByRole("radio", { name: "3D" }).click();
  const canvas = views.locator(".box3d canvas").first();
  await canvas.scrollIntoViewIfNeeded();
  await canvas.hover();
  // The listener reports whether it kept the wheel for itself.
  const kept = (ctrl: boolean) =>
    canvas.evaluate((c, ctrlKey) => {
      const e = new WheelEvent("wheel", { deltaY: 120, ctrlKey, bubbles: true, cancelable: true });
      c.dispatchEvent(e);
      return e.defaultPrevented;
    }, ctrl);
  expect(await kept(false)).toBe(false);
  await expect.poll(() => kept(true)).toBe(true);
});
