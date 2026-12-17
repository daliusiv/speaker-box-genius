import { expect, test } from "@playwright/test";
import { openSystem, phoneBar, start } from "./nav.ts";

/** The app footer as a card (#1369): the brand block and four link columns, the same links as before. */
const LINKS: [group: string, name: string | RegExp, href: string | RegExp][] = [
  ["Start here", "Sealed or ported?", "/guides/sealed-vs-ported/"],
  ["Start here", "Passive radiator box", "/guides/passive-radiator-box/"],
  ["Start here", "Port size", "/guides/port-chuffing/"],
  ["Start here", "Car subwoofer boxes", "/guides/car-subwoofer/"],
  ["Start here", "Coming from WinISD", "/winisd-alternative/"],
  ["Learn", "Guides", "/guides/"],
  ["Learn", "Drivers", "/drivers/"],
  ["Learn", "Calculators", "/calculators/"],
  ["Learn", "Validation", "/validation/"],
  ["Project", "About", "/about/"],
  ["Project", /^Changelog/, "/changelog/"],
  ["Project", "GitHub", /\/speaker-box-genius$/],
  ["Project", "Licence", /\/blob\/main\/LICENSE$/],
  ["Project", "Privacy", "/privacy/"],
  ["Help", "Report a problem", /\/issues\/new\?template=bug\.yml/],
  ["Help", "Driver data credits", /\/blob\/main\/docs\/data-sources\.md$/],
];

async function footer(page: import("@playwright/test").Page) {
  await start(page);
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (phoneBar(page) && (await charts.isVisible())) await charts.click();
  const f = page.locator("footer.site-footer");
  await f.scrollIntoViewIfNeeded();
  return f;
}

test("Footer: brand block, licence lines and the same 17 links in four groups; no live box losses", async ({ page }) => {
  const f = await footer(page);
  await expect(f.locator(".ui-card")).toHaveCount(1);
  await expect(f.locator(".ui-brand")).toHaveText("Speaker Box Genius");
  await expect(f).toContainText("Box, crossover and build, validated against WinISD, Hornresp, XSim and VituixCAD. Free, in your browser.");
  await expect(f).toContainText("Free for non-commercial use.");
  await expect(f.getByRole("link", { name: "contact me on GitHub" })).toHaveAttribute("href", /\/speaker-box-genius\/issues$/);
  await expect(f).not.toContainText("Box losses");
  await expect(f).not.toContainText("Small-signal lumped model");
  const nav = f.getByRole("navigation", { name: "Site" });
  await expect(nav.locator(".ui-link-group-title")).toHaveText(["Start here", "Learn", "Project", "Help"]);
  for (const [group, name, href] of LINKS) {
    const col = nav.locator(".ui-link-group").filter({ has: page.locator(".ui-link-group-title", { hasText: group }) });
    await expect(col.getByRole("link", { name }), `${group} › ${name}`).toHaveAttribute("href", href);
  }
  await expect(nav.getByRole("link")).toHaveCount(16);
  // The 17th: Getting started tips, a button while the tips are closed.
  await expect(nav.getByRole("button", { name: "Getting started tips" })).toBeVisible();
  await expect(f.locator("[data-ph-capture-attribute-ui_area=footer]")).toHaveCount(0);
  await expect(f).toHaveAttribute("data-ph-capture-attribute-ui_area", "footer");
});

test("Footer: Getting started tips leaves the Help column while the tips are open", async ({ page }) => {
  const f = await footer(page);
  await f.getByRole("button", { name: "Getting started tips" }).click();
  await expect(page.getByRole("region", { name: "Getting started" })).toBeVisible();
  await expect(f.getByRole("button", { name: "Getting started tips" })).toHaveCount(0);
  await expect(f.getByRole("link", { name: "Report a problem" })).toBeVisible();
});

test("Footer: wide card puts the brand beside the columns; phones show the groups two by two", async ({ page }) => {
  const f = await footer(page);
  const brand = (await f.locator(".footer-about").boundingBox())!;
  const titles = f.locator(".ui-link-group-title");
  const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => (await titles.nth(i).boundingBox())!));
  if (phoneBar(page)) {
    expect(boxes[0]!.y).toBeGreaterThan(brand.y + brand.height - 1);
    expect(Math.abs(boxes[0]!.y - boxes[1]!.y)).toBeLessThan(2);
    expect(boxes[2]!.y).toBeGreaterThan(boxes[0]!.y + 20);
    expect(Math.abs(boxes[0]!.x - boxes[2]!.x)).toBeLessThan(2);
  } else {
    expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(1);
  }
});

test("Footer: a mid-width card (~600 px, a ~1000 px window) puts the brand on top and the four groups in one row (#1468, from #1512 nit 1)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a desktop window");
  await page.setViewportSize({ width: 1000, height: 900 });
  const f = await footer(page);
  const card = (await f.locator(".ui-card").boundingBox())!;
  expect(card.width).toBeGreaterThan(540);
  expect(card.width).toBeLessThan(680);
  const brand = (await f.locator(".footer-about").boundingBox())!;
  const titles = f.locator(".ui-link-group-title");
  const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => (await titles.nth(i).boundingBox())!));
  expect(boxes[0]!.y).toBeGreaterThan(brand.y + brand.height - 1);
  expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(1);
  for (let i = 1; i < 4; i++) expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x);
});

test("Settings › Simulation › Help: the model's limits, moved from the footer", async ({ page }) => {
  await start(page);
  await openSystem(page, "Settings");
  const card = page.locator(".ui-card").filter({ has: page.locator(".ui-card-title", { hasText: /^Simulation$/ }) }).first();
  await card.getByRole("button", { name: "More for Simulation" }).click();
  await page.getByRole("menu", { name: "More for Simulation" }).getByRole("menuitem", { name: "Help" }).click();
  const sheet = page.getByRole("dialog", { name: "Simulation" });
  const model = sheet.locator("dl > div", { has: page.locator("dt", { hasText: /^Model$/ }) }).locator("dd");
  await expect(model).toHaveText("Small-signal lumped model: no Bl/Cms non-linearity (port compression and a hot voice coil are in Settings).");
});
