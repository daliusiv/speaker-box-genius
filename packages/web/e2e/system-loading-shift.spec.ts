import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

// A 3-way: woofer, mid, tweeter (no box).
const THREE_WAY = "#z=pZPNjpswFIVfJbprx7WNyUy8y2S66Gb6M4suqgoZcBJrADO2AxlFvHtlSICJqlZqd8b3-Pr4foczNCA4gtzqRtkHK6scBHw8ybIu1GJzzLUBBLVplQVBEaRytysUiDOYCoS3R9UhaExxLPvNVuf-kGQlCE7xCsFB6f3B9xsxQ5Cr-lpe4XsEuZal8srOTnhTfx-bsGHjcTwWUcy60MfpfeVA_DiDDoZzCghedG_eKVmoHBBUMpiC5-G7Q1ctm7SNqvxc-8VY_04bTdraznTSOd2ohZW5lt5YB91PBK5W8iUM6gytfJvZa4M9a8LgoDVmp-x0RRtNtVIHL9lBlqmyn6rh5KRkk9K3Kgyuv9b4g7LDbQPGp8vDHxabzByd15lbPD_QeLvZRmTJ4Rb3XDgWP1u918GCS5fyWv3gUhpnMru08S68dedARAzHCF5LB4LjFUXwqhwIgiOO4NUPS4qgkS4pQDCCGQKrQESYInB5kpUMxD1DUJYu2YOgFEcI0qJv1yEoVFIeQhfKEJxKeUrKkCkEtUpaEDH5t1AgaNJgKMYcQW2VUx4EfPXZguA7cteP93fpputgb5ZuxsNDpnwziu9u8j2ceZfv8Jh3-aY8jHEA8KhdHbwRzKIuhOBPcNn62-Nmu9wS8t-A2drmMltm11YT5BUhF8Ys8LsgXo-EV3wkTDBhhPML5AnxOvzjF8YE83hgzDCfMybxjDHBbMRMyd8463Ri_GQWqTndMLydLaFdEBTaeVXpat9rtPOyylQSQCI49WiqY1EgeBvXXdf9Ag";

// #490: System must not move once it has drawn. Its code is held back, as on a slow first load.
test("#490: while System's code loads, Listening waits for Crossover and the loading cards are chart-sized", async ({ page, isMobile }) => {
  test.slow();
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  await page.route(/SystemView/, async (r) => {
    await held;
    await r.continue();
  });
  await start(page, "/app/?view=system" + THREE_WAY);
  const loading = page.locator(".system-loading .ui-card").first();
  await expect(loading).toBeVisible();
  // Not shown above where Crossover will land (it pushed Listening off the screen). A phone opens on the charts.
  if (!isMobile) await expect(page.locator("#panel-system").getByRole("heading", { name: "Listening" })).toHaveCount(0);
  // The real charts are 350–650 px; 84 px cards let the column collapse and jump back.
  expect((await loading.boundingBox())!.height).toBeGreaterThan(300);
  release();
  await expect(page.locator(".system-loading")).toHaveCount(0, { timeout: 30_000 });
  if (!isMobile) await expect(page.locator("#panel-system").getByRole("heading", { name: "Listening" })).toBeVisible();
});
