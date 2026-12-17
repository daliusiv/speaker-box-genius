import type { Locator, Page } from "@playwright/test";
import { openBuild, openSystem, phoneBar, settled, start, systemChart, pickView, openAddWaySheet, waySwitch } from "./nav.ts";

/**
 * The app's screens ("surfaces"): how to reach each one and the element that is the screen.
 * `pnpm shots <surface>` screenshots them at 390 and 1280 px (e2e/shots.spec.ts), and the layout
 * check (e2e/layout.spec.ts) runs on the ones marked `check`. `files` are the TSX files the
 * surface renders: every migrated file must be listed under one (test/surfaces.test.ts).
 * A surface is checked once its screen is migrated (legacy screens join as they migrate).
 */
export interface Surface {
  files: string[];
  /** Run the layout check on it. */
  check: boolean;
  /** Why a surface showing a migrated file isn't checked (its host screen is still legacy). */
  uncheckedBecause?: string;
  /** Rows that show variants side by side (the /ui catalogue), not a screen's action row. */
  demoRows?: string;
  /** A screen one layout has only (the phone's drive sheet): the other project skips it. */
  only?: "phone" | "desktop";
  /** Extra containers whose rows share one right edge (the catalogue's specimens). */
  groups?: string;
  /** `pnpm shots` also takes what opens outside the element (a list opening upward above a bar). */
  spill?: boolean;
  open: (page: Page) => Promise<Locator>;
}

/** The demo's two-way speaker (from e2e/ui-cleanup.spec.ts): System has two ways to show. */
export const TWO_WAY =
  "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

/** Build for a speaker whose woofer box is a new design of this kind (a folded line, an open baffle…). */
const buildOf = async (page: Page, kind: "line" | "ob" | "ib", patch: Record<string, unknown>) => {
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign(kind, []), id: "b", ...patch };
  let st = { ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE;
  st = { ...st, speaker: { ...st.speaker, ways: st.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "b" } : w)) } };
  await start(page, "/app/#" + encodeState(st));
  await openBuild(page);
  await page.locator("#panel-build .ui-card").first().waitFor();
  return page.locator("#panel-build");
};

const system = async (page: Page, tab: "Ways" | "Parts") => {
  await start(page, `/app/${TWO_WAY}`);
  await openSystem(page, tab);
  await settled(page);
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  return page.locator("#panel-system");
};

const boxes = async (page: Page) => {
  await start(page);
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  await page.locator("#panel-boxes .bx-card").first().waitFor();
  return page.locator("#panel-boxes");
};

/** Boxes with a passive-radiator box added, its Passive radiator section open. */
const prBox = async (page: Page) => {
  // Three made-up PRs (8, 10 and 12 inch), so the finder has a database to search.
  const prs = [8, 10, 12].map((size_in, i) => ({
    id: `test-brand/pr-${size_in}`,
    brand: "Test Brand",
    model: `PR ${size_in}`,
    size_in,
    params: { mms_g: 60 + 50 * i, sd_cm2: 220 + 130 * i, xmax_mm: 12 + 3 * i, qms: 6, vas_l: 40 + 30 * i },
  }));
  const index = { generated: "2026-01-01T00:00:00.000Z", brands: { "test-brand": { name: "Test Brand" } }, drivers: [], passiveRadiators: prs.map(({ id, brand, model, size_in, params }) => ({ id, brand, model, size_in, sd_cm2: params.sd_cm2, xmax_mm: params.xmax_mm, status: "community", source: "datasheet" })) };
  const shard = { drivers: {}, passiveRadiators: Object.fromEntries(prs.map(({ id, brand, model, params }) => [id, { brand, model, params }])) };
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.route("**/db/test-brand.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(shard) }));
  const panel = await boxes(page);
  await panel.getByRole("button", { name: "Add a box" }).click();
  await page.getByRole("menu", { name: "Box type" }).getByRole("menuitem", { name: "Passive radiators" }).click();
  const card = panel.locator('.bx-card[data-kind="pr"]').last();
  const mass = card.getByLabel("Added mass").first();
  if (!(await mass.isVisible())) await card.getByText(/^Passive radiators?$/).first().click();
  await mass.waitFor();
  return card;
};

export const SURFACES: Record<string, Surface> = {
  ui: {
    files: ["src/ui/catalog/Catalog.tsx", "src/ui/catalog/main.tsx"],
    check: true,
    demoRows: ".cat-row",
    groups: ".cat-specimen",
    open: async (page) => {
      await page.goto("/ui/");
      await page.evaluate(() => document.fonts.ready);
      return page.locator("main.cat");
    },
  },
  "ui-layout": {
    files: ["src/ui/Layout.tsx"],
    check: false,
    uncheckedBecause: "part of the ui surface",
    open: async (page) => {
      await page.goto("/ui/");
      await page.evaluate(() => document.fonts.ready);
      return page.locator("#layout");
    },
  },
  driver: {
    files: ["src/DriverCard.tsx", "src/ModifiedLine.tsx", "src/ImportNotice.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
      await page.locator("#panel-driver .ui-card").first().waitFor();
      return page.locator("#panel-driver");
    },
  },
  boxes: { files: ["src/Designs.tsx"], check: true, open: boxes },
  "ts-editor": {
    files: ["src/TsEditor.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
      const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
      if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
      const editor = page.locator(".ts-editor").first();
      await editor.waitFor();
      // An inset under the picker on wide screens, a sheet on phones.
      const sheet = page.locator("dialog[open]").filter({ has: editor });
      return (await sheet.count()) ? sheet : editor;
    },
  },
  "boxes-stuffing": {
    files: ["src/StuffingFields.tsx"],
    check: true,
    open: async (page) => {
      const panel = await boxes(page);
      const card = panel.locator('.bx-card[data-kind="sealed"]').first();
      await card.locator("summary", { hasText: "Stuffing" }).first().click();
      await card.locator(".stuffing").waitFor();
      return card;
    },
  },
  library: {
    files: ["src/Library.tsx"],
    check: true,
    open: async (page) => {
      // The tests run without the driver database: a small made-up index, so the picker has rows.
      const drivers = Array.from({ length: 40 }, (_, i) => ({
        id: `test-brand/w${i}`,
        brand: "Test Brand",
        model: `W${i}${i === 3 ? " Reference Subwoofer with a very long model name" : ""}`,
        type: "woofer",
        ohms: i % 2 ? 4 : 8,
        size_in: 6 + (i % 10),
        fs: 20 + i,
        qts: 0.3 + (i % 20) / 100,
        qes: 0.35 + (i % 20) / 100,
        vas_l: 20 + i,
        xmax_mm: 4 + (i % 12),
        pe_w: 100 + (i % 10) * 50,
        sd_cm2: 130 + i * 10,
        status: "community",
        source: "datasheet",
      }));
      const index = JSON.stringify({ generated: "2026-01-01T00:00:00.000Z", brands: { "test-brand": { name: "Test Brand" } }, drivers, passiveRadiators: [] });
      await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: index }));
      await start(page);
      await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
      await page.locator("#panel-driver .ui-field-button").first().click();
      const dialog = page.getByRole("dialog", { name: "Driver database" });
      await dialog.locator("tbody tr").first().waitFor();
      return dialog;
    },
  },
  "pr-finder": {
    files: ["src/PrFinder.tsx"],
    check: true,
    open: async (page) => {
      const card = await prBox(page);
      await card.getByRole("button", { name: "Find a PR for this driver…" }).click();
      const dialog = page.getByRole("dialog", { name: "Find a passive radiator" });
      await dialog.locator(".pr-result").first().waitFor({ timeout: 60_000 });
      await dialog.locator('[role="status"]').waitFor({ state: "detached", timeout: 60_000 });
      return dialog;
    },
  },
  "pr-tuning": {
    files: ["src/PrTuning.tsx"],
    check: true,
    open: async (page) => {
      const card = await prBox(page);
      // In the card's ⋯ (#1345 item 37).
      await card.getByRole("button", { name: /^More for / }).click();
      await page.getByRole("menuitem", { name: "Find best tuning…" }).click();
      const dialog = page.getByRole("dialog", { name: "Best tuning for this passive radiator" });
      await dialog.getByRole("button", { name: "Use this tuning" }).or(dialog.getByText("No tuning works")).first().waitFor({ timeout: 60_000 });
      return dialog;
    },
  },
  "app-menu": {
    files: ["src/AppMenu.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
      const panel = page.getByRole("menu", { name: "Menu" });
      await panel.waitFor();
      return panel;
    },
  },
  "open-window": {
    files: ["src/OpenWindow.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: /Open \/ Import/ }).click();
      const sheet = page.getByRole("dialog", { name: "Open / Import" });
      await sheet.getByRole("button", { name: "Choose a file" }).waitFor();
      return sheet;
    },
  },
  welcome: {
    files: ["src/Welcome.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: "Getting started tips" }).click();
      const card = page.getByRole("region", { name: "Getting started" });
      await card.waitFor();
      return card;
    },
  },
  measure: {
    files: ["src/Measure.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
      const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
      if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
      await page.getByRole("button", { name: "T/S actions" }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: /Measure from an impedance sweep/ }).press("Enter");
      const card = page.locator("#measure-panel section.ui-card");
      await card.waitFor();
      await page.keyboard.press("Escape");
      return card;
    },
  },
  "xsim-import": {
    files: ["src/XsimImportSheet.tsx"],
    check: true,
    open: async (page) => {
      const { readFileSync } = await import("node:fs");
      await start(page);
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: /Open \/ Import/ }).click();
      const buffer = readFileSync(new URL("../test/fixtures/xsim4-2way.dxo", import.meta.url));
      await page.locator("dialog.open-window input[type=file]").setInputFiles({ name: "xsim4-2way.dxo", mimeType: "application/octet-stream", buffer });
      const sheet = page.locator("dialog.xsim-import");
      await sheet.waitFor();
      return sheet;
    },
  },
  submit: {
    files: ["src/SubmitDialog.tsx"],
    check: false,
    uncheckedBecause: "Submit to database… opens the window only in a build with VITE_SUBMIT_ENDPOINT set (the test server has none)",
    open: async (page) => {
      await start(page);
      await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
      const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
      if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
      await page.getByRole("button", { name: "T/S actions" }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: /Submit to database/ }).press("Enter");
      const sheet = page.locator("dialog.sd[open]");
      await sheet.waitFor();
      return sheet;
    },
  },
  journey: {
    files: ["src/JourneyLine.tsx"],
    check: true,
    open: async (page) => {
      // The suite hides the line (playwright.config.ts storageState): show it again.
      await page.goto("/app/");
      await page.evaluate(() => {
        localStorage.removeItem("sbg.journey-hidden");
        localStorage.removeItem("sbg.journey-shared");
      });
      await start(page);
      const line = page.locator(".journey-line").first();
      await line.waitFor();
      return line;
    },
  },
  /** A 2-way speaker whose lowest way is a subwoofer: its charts keep the bass range. */
  "sub-way": {
    files: [],
    check: true,
    open: async (page) => {
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      const { addWay, newWay } = await import("../src/speaker.ts");
      const r = addWay(DEFAULT_STATE, "tweeter", newWay());
      if (typeof r === "string") throw new Error(r);
      const st = { ...r.state, speaker: { ...r.state.speaker, viewWay: 0, ways: r.state.speaker.ways.map((w, i) => (i === 0 ? { ...w, role: "subwoofer" as const } : w)) } };
      await start(page, "/app/#" + encodeState(st));
      await settled(page);
      const fig = page.locator("figure.chart:visible").first();
      await fig.locator("svg[role=img]").waitFor();
      return fig;
    },
  },
  "in-speaker": {
    files: ["src/InSpeakerCard.tsx"],
    check: true,
    open: async (page) => {
      await start(page, `/app/${TWO_WAY}`);
      await pickView(page, "Tweeter");
      await settled(page);
      const tabs = page.locator(".phone-tabs");
      if (await tabs.isVisible()) await tabs.getByRole("tab", { name: /Driver/ }).click();
      // The way's place in the speaker (Used as, Add a box) sits in the Driver card.
      const card = page.locator("section.dv-card:visible").first();
      await card.waitFor();
      return card;
    },
  },
  export: {
    files: ["src/ExportWindow.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: /Save & Export/ }).click();
      const sheet = page.locator("dialog.export-window[open]");
      await sheet.waitFor();
      return sheet;
    },
  },
  share: {
    files: ["src/Share.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: /^Share/ }).click();
      const sheet = page.getByRole("dialog", { name: "Share design" });
      await sheet.locator(".share-preview img").waitFor();
      return sheet;
    },
  },
  "panel-tabs": {
    files: ["src/PanelTabs.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      const tabs = page.locator(".panel-tabs").locator("visible=true").first();
      await tabs.waitFor();
      return tabs;
    },
  },
  launcher: {
    files: ["src/DesignAssistant.tsx"],
    check: true,
    open: async (page) => {
      await page.goto("/app/");
      await page.evaluate(() => localStorage.clear());
      await page.goto("/app/");
      await page.evaluate(() => document.fonts.ready);
      const dialog = page.getByRole("dialog", { name: "Start a new project" });
      await dialog.getByText("Start with a driver").waitFor();
      return dialog;
    },
  },
  "assistant-limits": {
    files: ["src/DesignAssistant.tsx"],
    check: true,
    open: async (page) => {
      await page.goto("/app/");
      await page.evaluate(() => localStorage.clear());
      await page.goto("/app/");
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole("dialog", { name: "Start a new project" }).getByText("Find the best driver for my box or space").click();
      const dialog = page.getByRole("dialog", { name: "Design assistant" });
      await dialog.locator(".ui-tile").first().click();
      await dialog.getByRole("button", { name: "Show matching drivers" }).waitFor();
      return dialog;
    },
  },
  "assistant-results": {
    files: ["src/DesignAssistant.tsx"],
    check: true,
    open: async (page) => {
      // Three made-up subwoofers (10, 12, 15 inch), so the search has drivers to simulate.
      const subs = [10, 12, 15].map((size_in, i) => ({
        id: `test-brand/sub-${size_in}`,
        brand: "Test Brand",
        model: `Sub ${size_in}`,
        size_in,
        ts: { fs: 32 - 4 * i, qts: 0.42, qes: 0.47, qms: 4.5, vas_l: 40 + 35 * i, re: 3.4, sd_cm2: 330 + 200 * i, xmax_mm: 10 + 3 * i, pe_w: 300 + 150 * i, le_mh: 1.5 },
      }));
      const index = {
        generated: "2026-01-01T00:00:00.000Z",
        brands: { "test-brand": { name: "Test Brand" } },
        drivers: subs.map(({ id, brand, model, size_in, ts }) => ({ id, brand, model, type: "subwoofer", ohms: 4, size_in, ...ts, status: "community", source: "datasheet" })),
        passiveRadiators: [],
      };
      const shard = { drivers: Object.fromEntries(subs.map(({ id, brand, model, ts }) => [id, { brand, model, nominal_ohms: 4, ts }])), passiveRadiators: {} };
      await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
      await page.route("**/db/test-brand.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(shard) }));
      await page.goto("/app/");
      await page.evaluate(() => localStorage.clear());
      await page.goto("/app/");
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole("dialog", { name: "Start a new project" }).getByText("Find the best driver for my box or space").click();
      const dialog = page.getByRole("dialog", { name: "Design assistant" });
      await dialog.locator(".ui-tile").first().click();
      await dialog.getByRole("button", { name: "Show matching drivers" }).click();
      await dialog.locator(".assist-card").first().waitFor({ timeout: 60_000 });
      await dialog.locator('[role="status"]').waitFor({ state: "detached", timeout: 60_000 });
      return dialog;
    },
  },
  "drive-sheet": {
    files: ["src/DriveSheet.tsx"],
    check: true,
    only: "phone",
    open: async (page) => {
      await start(page);
      await page.locator(".drive-chip").locator("visible=true").first().click();
      const sheet = page.locator(".drive-sheet");
      await sheet.getByRole("radiogroup", { name: "Drive by" }).waitFor();
      return sheet;
    },
  },
  "boxes-line": {
    files: ["src/LineBody.tsx"],
    check: true,
    open: async (page) => {
      const panel = await boxes(page);
      await panel.getByRole("button", { name: "Add a box" }).click();
      await page.getByRole("menu", { name: "Box type" }).getByRole("menuitem", { name: "Transmission line" }).click();
      const card = panel.locator('.bx-card[data-kind="line"]').last();
      await card.waitFor();
      await card.scrollIntoViewIfNeeded();
      return card;
    },
  },
  "line-profile": {
    files: ["src/LineProfile.tsx"],
    check: true,
    open: async (page) => {
      const card = await SURFACES["boxes-line"]!.open(page);
      const section = card.locator("details.ui-section").filter({ hasText: "Pressure and air speed inside" });
      await section.locator("summary").click();
      await section.locator("svg[role=img]").waitFor();
      return section;
    },
  },
  "compare-types": {
    files: ["src/CompareTypesWindow.tsx"],
    check: true,
    open: async (page) => {
      const card = await SURFACES["boxes-line"]!.open(page);
      await card.getByRole("button", { name: "Compare types" }).click();
      const dialog = page.getByRole("dialog", { name: "Compare types" });
      await dialog.getByText("Starting points from the presets").waitFor({ timeout: 60_000 });
      return dialog;
    },
  },
  build: {
    files: ["src/VolumePanel.tsx", "src/BuildSheet.tsx", "src/WedgeFields.tsx", "src/SpeakerBuild.tsx", "src/Box3D.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await openBuild(page);
      await page.locator("#panel-build .ui-section").first().waitFor();
      return page.locator("#panel-build");
    },
  },
  /** Build's Ways card on a two-way speaker, the first row open: place, mounting and box of a way. */
  "build-ways": {
    files: ["src/WaysCard.tsx"],
    check: true,
    open: async (page) => {
      await start(page, "/app/" + TWO_WAY);
      await openBuild(page);
      const row = page.locator("#panel-build details.ui-section").first();
      await row.locator("summary").click();
      await row.getByLabel("From left").waitFor();
      return page.locator("#panel-build");
    },
  },
  /** Build's Ways row of a PR box (#999): Position (the box's own setting), a block per PR group. */
  "build-prs": {
    files: [],
    check: true,
    open: async (page) => {
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      const pr = DEFAULT_STATE.designs.find((d) => d.kind === "pr")!;
      let st = { ...DEFAULT_STATE } as typeof DEFAULT_STATE;
      st = { ...st, speaker: { ...st.speaker, ways: st.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
      st = { ...st, volume: { ...st.volume, shape: "box", width_cm: 37, height_cm: 46, depth_cm: 42, link: pr.id, prs: [{ cutout_mm: 230, flush: true }] } };
      await start(page, "/app/#" + encodeState(st));
      await openBuild(page);
      await page.locator("#panel-build details.ui-section").first().locator("summary").click();
      await page.locator("#panel-build .build-pr-group").first().waitFor();
      return page.locator("#panel-build");
    },
  },
  /** Build with a ported box whose port is on the back (#1065): the Port block in the Ways row, the Back view and the holes' centres. */
  "build-vent": {
    files: ["src/VentPlaceFields.tsx", "src/VentViews.tsx"],
    check: true,
    open: async (page) => {
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      const d = DEFAULT_STATE.designs.find((x) => x.kind === "vented")!;
      let st = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === d.id ? { ...x, vent: { wall: "back" as const, x_cm: 12, y_cm: 37.5 } } : x)) } as typeof DEFAULT_STATE;
      st = { ...st, speaker: { ...st.speaker, ways: st.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } };
      st = { ...st, volume: { ...st.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: d.id } };
      await start(page, "/app/#" + encodeState(st));
      await openBuild(page);
      await page.locator("#panel-build details.ui-section").first().locator("summary").click();
      await page.locator("#panel-build").getByRole("button", { name: "Wall: Back" }).waitFor();
      return page.locator("#panel-build");
    },
  },
  "build-line": {
    files: ["src/BuildOther.tsx", "src/ChamberUI.tsx"],
    check: true,
    open: (page) => buildOf(page, "line", { fold: { width_cm: 30, folds: 2 } }),
  },
  "build-ob": {
    files: [],
    check: true,
    open: (page) => buildOf(page, "ob", { frame: "h", depth_cm: 30 }),
  },
  // A view whose code can't load (#1211): Settings with its file blocked, showing "This part couldn't load." + Try again.
  fallback: {
    files: ["src/ViewFallback.tsx"],
    check: true,
    open: async (page) => {
      await page.addInitScript(() => sessionStorage.setItem("sbg-chunk-reload", String(Date.now())));
      await page.route(/SettingsPanel[^/]*\.(js|tsx)(\?.*)?$/, (r) => r.abort());
      await start(page);
      await openSystem(page, "Settings");
      await page.locator("#panel-settings .ui-notice").waitFor();
      return page.locator("#panel-settings");
    },
  },
  settings: {
    files: ["src/SettingsPanel.tsx", "src/AmpFromRatings.tsx", "src/components.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      await openSystem(page, "Settings");
      await page.locator("#panel-settings .ui-section").first().waitFor();
      return page.locator("#panel-settings");
    },
  },
  "system-ways": {
    files: ["src/SystemView.tsx", "src/HighPass.tsx", "src/Eq.tsx", "src/RoomGain.tsx", "src/DspExport.tsx", "src/BaffleFrd.tsx", "src/Measured.tsx"],
    check: true,
    open: async (page) => {
      const panel = await system(page, "Ways");
      await page.locator(".xo-way .ui-card-head").first().waitFor();
      return panel;
    },
  },
  directivity: {
    files: ["src/DirectivityCard.tsx"],
    check: true,
    open: async (page) => {
      await system(page, "Ways");
      const charts = page.getByRole("tablist", { name: "Controls" }).getByRole("tab", { name: "Charts" });
      if (await charts.isVisible()) await charts.click();
      await systemChart(page, "Power & DI");
      const fig = page.locator('figure[data-chart="system-spin"]').locator("visible=true").first();
      await fig.locator("svg[role=img]").waitFor();
      await fig.scrollIntoViewIfNeeded();
      return fig;
    },
  },
  "system-response": {
    files: ["src/SystemView.tsx", "src/ui/ToggleGroup.tsx"],
    check: true,
    open: async (page) => {
      await system(page, "Ways");
      const charts = page.getByRole("tablist", { name: "Controls" }).getByRole("tab", { name: "Charts" });
      if (await charts.isVisible()) await charts.click();
      await systemChart(page, "Response");
      const fig = page.locator('figure[data-chart="system-spl"]').locator("visible=true").first();
      await fig.locator("svg[role=img]").waitFor();
      await fig.scrollIntoViewIfNeeded();
      return fig;
    },
  },
  "system-schematic": {
    files: ["src/xoSchematic.tsx"],
    check: true,
    open: async (page) => {
      await system(page, "Ways");
      // The LR4 starting point's parts, so every way's network has parts to draw.
      await page.getByRole("button", { name: "Apply starting point" }).click();
      const charts = page.getByRole("tablist", { name: "Controls" }).getByRole("tab", { name: "Charts" });
      if (await charts.isVisible()) await charts.click();
      const fig = page.locator('figure[data-chart="system-schematic"]').locator("visible=true").first();
      await fig.locator("svg.xo-schematic").first().waitFor();
      await fig.scrollIntoViewIfNeeded();
      return fig;
    },
  },
  checks: {
    files: ["src/Checks.tsx"],
    check: true,
    open: async (page) => {
      // The default speaker driven hard: issues over a limit, so the list has rows.
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, drive: "watts", power: 1000 }));
      await page.locator(".ck-badge").locator("visible=true").first().click();
      const panel = page.locator("aside.ck-panel, dialog.ck-sheet").locator("visible=true").first();
      await panel.locator(".ck-row").first().waitFor();
      return panel;
    },
  },
  "checks-compare": {
    files: ["src/Checks.tsx"],
    check: true,
    open: async (page) => {
      // Comparing boxes with the long names the assistant gives them (#1105): the compare table must fit its card.
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      const designs = DEFAULT_STATE.designs.map((d) => ({ ...d, name: `${d.name} SDF-375F75PR01-04` }));
      await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, designs, drive: "watts", power: 1000 }));
      await page.locator(".ck-badge").locator("visible=true").first().click();
      const panel = page.locator("aside.ck-panel, dialog.ck-sheet").locator("visible=true").first();
      await panel.locator(".ck-cmp td").first().waitFor();
      return panel.locator(".ck-fix");
    },
  },
  "system-cards": {
    files: ["src/SystemCards.tsx"],
    check: true,
    open: async (page) => {
      const panel = await system(page, "Ways");
      return panel.locator(".ui-card").filter({ hasText: "Listening" }).first();
    },
  },
  "system-parts": {
    files: ["src/PartsTab.tsx"],
    check: true,
    open: async (page) => {
      await system(page, "Parts");
      const panel = page.locator(".system-panel").filter({ has: page.locator(".ui-card-title", { hasText: "Parts list" }) });
      await panel.waitFor();
      return panel;
    },
  },
  "speaker-bar": {
    files: ["src/SpeakerBar.tsx"],
    check: true,
    // Under 768 px the Speaker bar is the view switcher in the bottom bar (#1456).
    open: async (page) => {
      await start(page, `/app/${TWO_WAY}`);
      return phoneBar(page) ? page.locator("nav.phone-nav") : page.locator("nav.speaker-bar");
    },
  },
  "view-switcher": {
    files: ["src/SpeakerBar.tsx"],
    check: true,
    only: "phone",
    // The list opens upward, above the bar: the shot takes it too.
    spill: true,
    // The view switcher with its list open (the list is inside the bottom bar).
    open: async (page) => {
      await start(page, `/app/${TWO_WAY}`);
      await waySwitch(page).click();
      await page.locator(".way-switch .ui-menu-list").waitFor();
      return page.locator("nav.phone-nav");
    },
  },
  "summary-phone": {
    files: ["src/App.tsx"],
    check: true,
    only: "phone",
    // The phone summary, unfolded: its table on the default project.
    open: async (page) => {
      await start(page);
      const summary = page.locator(".summary").first();
      await summary.locator(".summary-fold").click();
      await summary.locator("table").waitFor();
      return summary;
    },
  },
  "summary-program": {
    files: ["src/App.tsx"],
    check: true,
    only: "desktop",
    // The desktop summary table with a Program set: its Headroom group over the last two columns.
    open: async (page) => {
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      const st = { ...DEFAULT_STATE, settings: { ...DEFAULT_STATE.settings, signal: { program: true, crest_dB: 9, target_dB: null } } };
      await start(page, "/app/#" + encodeState(st));
      const summary = page.locator(".summary").first();
      await summary.locator("table").waitFor();
      return summary;
    },
  },
  "add-way": {
    files: ["src/AddWaySheet.tsx"],
    check: true,
    open: async (page) => {
      await start(page, `/app/${TWO_WAY}`);
      await openAddWaySheet(page);
      const sheet = page.getByRole("dialog", { name: "Add a way" });
      await sheet.waitFor();
      return sheet;
    },
  },
  "add-way-step2": {
    files: ["src/AddWaySheet.tsx"],
    check: true,
    open: async (page) => {
      await start(page, `/app/${TWO_WAY}`);
      await openAddWaySheet(page);
      const sheet = page.locator("dialog.add-way");
      await sheet.getByRole("button", { name: "Next" }).click();
      await sheet.getByRole("button", { name: /^Choose a / }).waitFor();
      return sheet;
    },
  },
  "way-source": {
    files: ["src/WaySourceSheet.tsx"],
    check: true,
    open: async (page) => {
      const panel = await system(page, "Ways");
      await panel.locator(".xo-way").first().getByRole("button", { name: /^Response:/ }).click();
      const sheet = page.getByRole("dialog", { name: /response data/ });
      await sheet.waitFor();
      return sheet;
    },
  },
  trace: {
    files: ["src/TraceSheet.tsx"],
    check: true,
    open: async (page) => {
      const panel = await system(page, "Ways");
      await panel.locator(".xo-way").first().getByRole("button", { name: /^Response:/ }).click();
      const source = page.getByRole("dialog", { name: /response data/ });
      await source.getByRole("button", { name: "Trace…" }).click();
      const sheet = page.locator("dialog.trace-sheet[open]");
      await sheet.waitFor();
      return sheet;
    },
  },
  /** The response chart's editor (Edit), its + Add menu open. */
  "chart-editor": {
    files: ["src/EditSlider.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      const charts = page.getByRole("tab", { name: /^\s*Charts\s*$/ }).locator("visible=true");
      if (await charts.count()) await charts.first().click();
      await page.locator("button.chart-edit").locator("visible=true").first().click();
      await page.locator(".edit-bar .edit-chips .ui-menu > button").locator("visible=true").first().click();
      await page.locator(".edit-chips .ui-menu-list").waitFor();
      return page.locator("figure.chart.editing").first();
    },
  },
  /** The charts with the drive past the limits: over-limit marks on the chart tabs, red strip chips. */
  "charts-over": {
    files: [],
    check: true,
    open: async (page) => {
      const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
      await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, drive: "watts", power: 1000 }));
      await page.evaluate(() => document.querySelectorAll(".notice-link, .toast").forEach((t) => t.remove()));
      return page.locator("main").first();
    },
  },
  /** Build's Views and Cut list (the build surface is its side panel); on a phone, the Cut list screen. */
  "build-views": {
    files: [],
    check: true,
    open: async (page) => {
      await start(page);
      await openBuild(page);
      const views = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
      if (await views.count()) await views.first().click();
      // The Cut list card comes a moment after the first table (the holes').
      await page.locator("main .build-sheet").locator("visible=true").first().waitFor();
      return page.locator("main").first();
    },
  },
  header: {
    files: ["src/DriveSlider.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      return page.locator("header.top");
    },
  },
  footer: {
    files: ["src/AppFooter.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      // On a phone the footer is under the Charts tab, after the charts.
      const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
      if (phoneBar(page) && (await charts.isVisible())) await charts.click();
      const footer = page.locator("footer.site-footer");
      await footer.scrollIntoViewIfNeeded();
      return footer;
    },
  },
  charts: {
    files: ["src/App.tsx", "src/ProgramControl.tsx", "src/AirChart.tsx"],
    check: true,
    open: async (page) => {
      await start(page);
      return page.locator("main").first();
    },
  },
};
