import { expect, test } from "@playwright/test";

/**
 * The home page never scrolls sideways. Its header grows once "Open the app" shows (the hero's
 * buttons scrolled away), so each width is measured after scrolling, from a small phone to a small
 * laptop, unfolded phones and tablets included. The page is site/landing.ts's own in the site's shell.
 */
const WIDTHS = [320, 353, 390, 430, 480, 600, 700, 768, 900, 1024, 1280];

test("home page: nothing is wider than the screen, before or after scrolling", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "sets its own widths");
  const { layout } = await import("../../../site/build.ts");
  const { LANDING, LANDING_SCRIPT, LANDING_STYLE, landingContent, landingData } = await import("../../../site/landing.ts");
  const links = Object.fromEntries(["sealed-calc", "subwoofer-example", "pr-example", "tl-example", "two-way", "three-way"].map((k) => [k, "/app/"]));
  const nav = ["Examples", "Validation", "Drivers", "Guides", "Calculators", "FAQ"].map((label) => ({ href: "#", label }));
  const html = layout({ ...LANDING, content: landingContent(await landingData(links)), guides: [], style: LANDING_STYLE, home: { headStart: "", ld: {}, nav, footer: "", tail: LANDING_SCRIPT } });
  await page.route("**/*", (r) => (new URL(r.request().url()).pathname === "/home-test/" ? r.fulfill({ contentType: "text/html", body: html }) : r.abort()));
  const extra = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/home-test/");
    expect(await extra(), `${width} px, at the top`).toBe(0);
    // The text sits in the middle of the big buttons, also of one wider than its text (#1999).
    const off = await page.locator(".lp-ctas .button").evaluateAll((els) =>
      els.map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const [t, b] = [r.getBoundingClientRect(), el.getBoundingClientRect()];
        return Math.abs((t.left + t.right) / 2 - (b.left + b.right) / 2);
      }),
    );
    expect(Math.max(...off), `${width} px, the buttons' text off centre`).toBeLessThan(1);
    await page.evaluate(() => scrollTo(0, 1500));
    await expect(page.locator(".top .button")).toBeVisible();
    expect(await extra(), `${width} px, scrolled`).toBe(0);
  }
});
