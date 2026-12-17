import { expect, test } from "@playwright/test";

/**
 * The website calculators' dropdown (src/calculators/calcSelect.ts) on the Box volume form: Box
 * volume renames its sizing field ("Ratio" for a box, "Solve for" for a car wedge) and the
 * dropdown's spoken name and window title follow (#1468, from #1526 nit 3; #1526's review found
 * them stuck on the first name). The form is site/calculators.ts's own; its script is the built
 * one on CI (`vite preview`) and the source locally (dev server).
 */
async function boxVolumePage(page: import("@playwright/test").Page) {
  const { boxVolumeForm } = await import("../../../site/calculators.ts");
  let src = "/src/calculators/boxVolume.ts";
  if (process.env.CI) {
    const { readFileSync } = await import("node:fs");
    const manifest = JSON.parse(readFileSync(new URL("../dist/.vite/manifest.json", import.meta.url), "utf8")) as Record<string, { file: string }>;
    src = `/${manifest["src/calculators/boxVolume.ts"]!.file}`;
  }
  await page.goto("/ui/");
  await page.setContent(`<!doctype html><html lang="en"><body><main>${boxVolumeForm()}</main><script type="module" src="${src}"></script></body></html>`);
  const form = page.locator("#bv-form");
  await expect(form).toBeVisible();
  // "Box size for a net volume" shows the sizing fields, Ratio among them.
  await page.locator("#bv-mode-size").check();
  return form;
}

test("Box volume: the sizing dropdown's name and window title follow the shape (Ratio / Solve for)", async ({ page }, info) => {
  const form = await boxVolumePage(page);
  const field = form.locator("#bv-sizing .calc-select-field");
  const label = form.locator("#bv-ratio-label");
  await expect(label).toHaveText("Ratio");
  await expect(field).toHaveAttribute("aria-label", /^Ratio: \S/);

  const shapes = [
    ["wedge", "Solve for"],
    ["box", "Ratio"],
  ] as const;
  for (const [shape, name] of shapes) {
    await form.locator(`input[name="bv-shape-chip"][value="${shape}"]`).check({ force: true });
    await expect(label).toHaveText(name);
    await expect(field).toHaveAttribute("aria-label", new RegExp(`^${name}: \\S`));
    await field.click();
    // A phone opens it as a window titled with the field's name; wider, a list under it.
    if (info.project.name === "phone") {
      const win = form.locator("dialog.calc-select-window[open]");
      await expect(win.locator("h2")).toHaveText(name);
      await expect(win).toHaveAttribute("aria-label", name);
      await expect(win.getByRole("menu")).toHaveAttribute("aria-label", name);
      await win.getByRole("button", { name: "Close" }).click();
      await expect(win).toHaveCount(0);
    } else {
      const list = form.locator(".calc-select-list");
      await expect(list).toHaveAttribute("aria-label", name);
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
    }
  }
});
