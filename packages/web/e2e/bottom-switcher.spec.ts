import { expect, test, type Page } from "@playwright/test";
import { openSystem, openView, pickView, settled, start, waySwitch } from "./nav.ts";

/** Under 768 px the view switcher is the bottom bar's first slot (#1456). */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";
const THREE_WAY = "#z=pZPNjpswFIVfJbprx7WNyUy8y2S66Gb6M4suqgoZcBJrADO2AxlFvHtlSICJqlZqd8b3-Pr4foczNCA4gtzqRtkHK6scBHw8ybIu1GJzzLUBBLVplQVBEaRytysUiDOYCoS3R9UhaExxLPvNVuf-kGQlCE7xCsFB6f3B9xsxQ5Cr-lpe4XsEuZal8srOTnhTfx-bsGHjcTwWUcy60MfpfeVA_DiDDoZzCghedG_eKVmoHBBUMpiC5-G7Q1ctm7SNqvxc-8VY_04bTdraznTSOd2ohZW5lt5YB91PBK5W8iUM6gytfJvZa4M9a8LgoDVmp-x0RRtNtVIHL9lBlqmyn6rh5KRkk9K3Kgyuv9b4g7LDbQPGp8vDHxabzByd15lbPD_QeLvZRmTJ4Rb3XDgWP1u918GCS5fyWv3gUhpnMru08S68dedARAzHCF5LB4LjFUXwqhwIgiOO4NUPS4qgkS4pQDCCGQKrQESYInB5kpUMxD1DUJYu2YOgFEcI0qJv1yEoVFIeQhfKEJxKeUrKkCkEtUpaEDH5t1AgaNJgKMYcQW2VUx4EfPXZguA7cteP93fpputgb5ZuxsNDpnwziu9u8j2ceZfv8Jh3-aY8jHEA8KhdHbwRzKIuhOBPcNn62-Nmu9wS8t-A2drmMltm11YT5BUhF8Ys8LsgXo-EV3wkTDBhhPML5AnxOvzjF8YE83hgzDCfMybxjDHBbMRMyd8463Ri_GQWqTndMLydLaFdEBTaeVXpat9rtPOyylQSQCI49WiqY1EgeBvXXdf9Ag";

const phoneOnly = (name: string) => test.skip(name !== "phone", "phones only");
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const bar = (page: Page) => page.locator("nav.phone-nav");
const list = (page: Page) => page.locator(".way-switch .ui-menu-list");

test("The header has no switcher; the bottom bar's first slot names the open way", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  await expect(page.locator("header.top .way-switch")).toHaveCount(0);
  await expect(page.locator("nav.speaker-bar")).toHaveCount(0);
  const sw = bar(page).getByRole("button", { name: "View: Woofer", exact: true });
  await expect(sw).toBeVisible();
  const charts = (await page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ }).boundingBox())!;
  expect((await sw.boundingBox())!.x).toBeLessThan(charts.x);
});

test("The switcher is a quarter of the bar with a divider", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  for (const view of ["Woofer", "Tweeter", "System", "Build"]) {
    if (view !== "Woofer") {
      await pickView(page, view);
      await settled(page);
    }
    await expect(openView(page, view)).toBeVisible();
    const slot = (await page.locator(".way-switch").boundingBox())!;
    const row = (await page.locator(".phone-bar").boundingBox())!;
    expect(Math.abs(slot.width - row.width / 4), view).toBeLessThanOrEqual(2);
    const tab = (await page.locator(".phone-tabs [role=tab]").first().boundingBox())!;
    expect(Math.abs(slot.height - tab.height), view).toBeLessThanOrEqual(0.5);
    expect(Math.round((await bar(page).boundingBox())!.height), view).toBe(66);
  }
  expect(await page.locator(".way-switch").evaluate((el) => getComputedStyle(el).borderInlineEndWidth)).toBe("1px");
});

test("The switcher's list opens above the bar, inside the window", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + THREE_WAY);
  await waySwitch(page).click();
  const l = (await list(page).boundingBox())!;
  const nav = (await bar(page).boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(l.y + l.height).toBeLessThanOrEqual(nav.y);
  expect(l.y).toBeGreaterThanOrEqual(0);
  expect(l.x).toBeGreaterThanOrEqual(0);
  expect(l.x + l.width).toBeLessThanOrEqual(vw);
});

test("The menu lists ways, Add a way, System, Build, then Settings; the open one is ticked", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  await waySwitch(page).click();
  const menu = page.locator(".way-switch").getByRole("menu");
  const rows = await menu.locator(".ui-menu-head, .ui-menu-item, .ui-menu-sep").evaluateAll((els) =>
    els.map((el) =>
      el.classList.contains("ui-menu-sep") ? "—" : `${el.classList.contains("ui-menu-head") ? "head" : el.getAttribute("role")}:${(el.querySelector(".ui-menu-item-label")?.firstChild?.textContent ?? el.textContent ?? "").trim()}`,
    ),
  );
  expect(rows).toEqual(["head:Ways", "menuitemradio:Woofer", "menuitemradio:Tweeter", "menuitem:Add a way…", "—", "menuitemradio:System", "menuitemradio:Build", "menuitemradio:Settings"]);
  await expect(menu.getByRole("menuitemradio", { name: /^Woofer/ })).toHaveAttribute("aria-checked", "true");
  await menu.getByRole("menuitemradio", { name: /^System/ }).click();
  await expect(bar(page).getByRole("button", { name: "View: System", exact: true })).toBeVisible();
  await expect(page.locator("#panel-system")).toBeAttached();
});

test("Add a way opens from the switcher", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  await waySwitch(page).click();
  await page.locator(".way-switch").getByRole("menuitem", { name: "Add a way…" }).click();
  await expect(page.locator("dialog.add-way")).toBeVisible();
});

test("An open list draws over a toast", async ({ page }, info) => {
  phoneOnly(info.project.name);
  // Sizing a 3-way's boxes takes 10–20 s on a loaded runner (as ui-cleanup's M4 + M5).
  test.slow();
  await start(page, "/app/" + THREE_WAY);
  await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  await page.getByRole("button", { name: /Size all/ }).first().click();
  await page.getByRole("menuitem", { name: /^Balanced/ }).click();
  const toast = page.locator(".toast");
  await expect(toast.locator(".toast-actions").getByRole("button", { name: "Undo" })).toBeVisible({ timeout: 30_000 });
  await waySwitch(page).click();
  await expect(list(page)).toBeVisible();
  await expect(async () => {
    const [t, l] = await Promise.all([toast.boundingBox(), list(page).boundingBox()]);
    expect(t).not.toBeNull();
    const x = Math.max(t!.x, l!.x) + 4;
    const y = Math.max(t!.y, l!.y) + 4;
    expect(x).toBeLessThan(Math.min(t!.x + t!.width, l!.x + l!.width));
    expect(y).toBeLessThan(Math.min(t!.y + t!.height, l!.y + l!.height));
    expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px!, py!)?.closest(".ui-menu-list"), [x, y])).toBe(true);
  }).toPass({ timeout: 10_000 });
});

test("A short window scrolls the list inside", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await page.setViewportSize({ width: 390, height: 320 });
  await start(page, "/app/" + THREE_WAY);
  await waySwitch(page).click();
  await expect(list(page)).toBeVisible();
  expect(await list(page).evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
  const l = (await list(page).boundingBox())!;
  expect(l.y).toBeGreaterThanOrEqual(0);
  expect(l.y + l.height).toBeLessThanOrEqual((await bar(page).boundingBox())!.y);
});

test("Picking another way keeps the scroll position; System starts at the top", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + THREE_WAY);
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
  await pickView(page, "Tweeter");
  await settled(page);
  await expect(openView(page, "Tweeter")).toBeVisible();
  const want = await page.evaluate(() => Math.min(400, document.documentElement.scrollHeight - innerHeight));
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - want)).toBeLessThanOrEqual(1);
  await pickView(page, "System");
  await settled(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("Picking the open way does nothing", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + THREE_WAY);
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
  await pickView(page, "Woofer");
  await expect(list(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(300);
  await expect(openView(page, "Woofer")).toBeVisible();
});

const settingsRow = (page: Page) => page.locator(".way-switch").getByRole("menuitemradio", { name: "Settings", exact: true });
const systemTabs = (page: Page) => page.locator(".phone-tabs [role=tab]");

test("Settings is in the menu, not in System's bar", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  await pickView(page, "System");
  await settled(page);
  await expect(systemTabs(page)).toHaveText([/Charts/, /Ways/, /Parts/]);
  await page.evaluate(() => window.scrollTo(0, 200));
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings")).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "View: Settings", exact: true })).toBeVisible();
  await expect(page.locator(".phone-tabs [role=tab][aria-selected=true]")).toHaveCount(0);
  await expect(systemTabs(page).first()).toHaveAttribute("tabindex", "0");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("With Settings open the menu ticks Settings, not System", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings")).toBeVisible();
  await waySwitch(page).click();
  await expect(settingsRow(page)).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".way-switch").getByRole("menuitemradio", { name: /^System/ })).toHaveAttribute("aria-checked", "false");
});

test("System from Settings shows System's charts", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings")).toBeVisible();
  await pickView(page, "System");
  await settled(page);
  await expect(openView(page, "System")).toBeVisible();
  await expect(page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-settings")).toHaveCount(0);
  // From a way after a Settings visit: System's remembered tab is Settings, but System shows its charts.
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings")).toBeVisible();
  await pickView(page, "Woofer");
  await settled(page);
  await pickView(page, "System");
  await settled(page);
  await expect(openView(page, "System")).toBeVisible();
  await expect(page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-settings")).toHaveCount(0);
});

test("A bottom tab leaves Settings", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings")).toBeVisible();
  await page.locator(".phone-tabs").getByRole("tab", { name: /Ways/ }).click();
  await expect(openView(page, "System")).toBeVisible();
  await expect(page.locator(".phone-tabs").getByRole("tab", { name: /Ways/ })).toHaveAttribute("aria-selected", "true");
});

test("Focus returns to the switcher after a pick", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, "/app/" + TWO_WAY);
  await waySwitch(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: /^Woofer/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: /^Tweeter/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("button", { name: "View: Tweeter", exact: true })).toBeFocused();
});

test("At 700 px wide there is no Speaker bar and the switcher is in the bottom bar", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await page.setViewportSize({ width: 700, height: 900 });
  await start(page);
  await expect(page.locator("nav.speaker-bar")).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: "View: Woofer", exact: true })).toBeVisible();
  expect((await page.locator(".phone-bar").boundingBox())!.width).toBeLessThanOrEqual(640);
});

test("Desktop keeps the Speaker bar and System's Settings tab", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop only");
  await start(page);
  await expect(page.locator("nav.speaker-bar")).toBeVisible();
  await expect(page.locator(".way-switch")).toHaveCount(0);
  await pickView(page, "System");
  await settled(page);
  await expect(page.locator(".system-tabs").getByRole("tab", { name: /Settings/ })).toBeVisible();
});

test("The app's name shows in the phone header and is never cut", async ({ page }, info) => {
  phoneOnly(info.project.name);
  for (const width of [390, 320, 280]) {
    await page.setViewportSize({ width, height: 700 });
    await start(page);
    const h1 = page.locator("header.top h1");
    await expect(h1, `${width}`).toBeVisible();
    expect(await h1.evaluate((el) => el.scrollWidth <= el.clientWidth), `${width}`).toBe(true);
    expect(await noOverflow(page), `${width}`).toBe(true);
  }
});

test("With the Offline badge the name gives way on a small phone", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  // The badge follows the window's offline event (a real network cut also drops the dev server's socket, which reloads the page).
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator(".offline-badge")).toBeVisible();
  expect((await page.locator("header.top h1").boundingBox())!.width).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.locator("header.top h1")).toBeVisible();
  expect((await page.locator("header.top h1").boundingBox())!.width).toBeGreaterThan(1);
});

test("A long way name is cut inside its slot", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "supertweeter", newWay());
  if (typeof r === "string") throw new Error(r);
  await page.goto("about:blank");
  await start(page, "/app/#" + encodeState(r.state));
  await pickView(page, "Super-tweeter");
  await settled(page);
  const label = page.locator(".way-switch .ui-menu-label");
  await expect(label).toHaveAttribute("title", "Super-tweeter");
  expect(await label.evaluate((el) => getComputedStyle(el).textOverflow)).toBe("ellipsis");
  const slot = (await page.locator(".way-switch").boundingBox())!;
  const row = (await page.locator(".phone-bar").boundingBox())!;
  expect(slot.width).toBeLessThanOrEqual(row.width / 4 + 2);
  expect(await noOverflow(page)).toBe(true);
});

test("Under 340 px the name stays", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await page.setViewportSize({ width: 300, height: 700 });
  await start(page);
  await expect(page.locator(".way-switch .ui-menu-label")).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});

test("A check's Show… from a way after a Settings visit shows System's charts, not Settings (#1472)", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { addWay } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  // The tweeter has no crossover yet: its check's fix is "Open the crossover" (show_system).
  const two = addWay(DEFAULT_STATE, "tweeter");
  if (typeof two === "string") throw new Error(two);
  await start(page, "/app/#" + encodeState(two.state));
  await openSystem(page, "Settings");
  await expect(page.locator("#panel-settings")).toBeVisible();
  await pickView(page, "Tweeter");
  await settled(page);
  // Checks from the way's charts (the summary's badge), as a sheet.
  await page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ }).click();
  await page.locator(".summary-checks, .summary-ok").first().click();
  const row = page.locator("dialog.ck-sheet[open] .ck-row", { hasText: "Tweeter has no crossover yet" });
  const show = row.getByRole("button", { name: "Open the crossover" });
  if (!(await show.isVisible())) await row.locator(".ck-line").click();
  await show.click();
  await settled(page);
  await expect(openView(page, "System")).toBeVisible();
  await expect(page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-settings")).toHaveCount(0);
});
