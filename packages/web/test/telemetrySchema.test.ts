import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPORT_FORMATS } from "../src/formats/registry.ts";
import { browserSaysNo, cleanEvent, EXPORT_FORMAT_IDS, linkRef, pushCapped, referrerBucket, USAGE_EVENTS, withoutRef } from "../src/telemetrySchema.ts";

const sdk = { $current_url: "https://speakerboxgenius.com/app/#v2.design", $browser: "Firefox", token: "phc_x", distinct_id: "$posthog_cookieless" };

test("crash reports always pass, with the design stripped from every address", () => {
  const e = cleanEvent({ event: "$exception", properties: { ...sdk, $exception_list: [{ value: "at https://speakerboxgenius.com/#x" }] } }, false)!;
  assert.equal(e.properties!.$current_url, "https://speakerboxgenius.com/app/");
  assert.equal(e.properties!.token, "phc_x", "the SDK's own keys stay");
  assert.doesNotMatch(JSON.stringify(e), /#/);
});

test("usage events leave only with usage stats on, and only if listed", () => {
  assert.ok(cleanEvent({ event: "design_added", properties: { box_type: "pr" } }, true));
  assert.equal(cleanEvent({ event: "design_added", properties: { box_type: "pr" } }, false), null);
  for (const ev of ["$autocapture", "$rageclick", "$dead_click", "$$heatmap", "$web_vitals", "$snapshot"]) {
    assert.ok(cleanEvent({ event: ev, properties: {} }, true), ev);
    assert.equal(cleanEvent({ event: ev, properties: {} }, false), null, ev);
  }
  for (const ev of ["$pageview", "$identify", "$set", "survey shown", "my_event"]) {
    assert.equal(cleanEvent({ event: ev, properties: {} }, true), null, ev);
  }
  assert.equal(cleanEvent(null, true), null);
});

test("free text can't leave: unknown keys and values off the list are dropped", () => {
  const e = cleanEvent(
    { event: "design_added", properties: { ...sdk, box_type: "pr", shape: "My big sub box", driver: "UM18-22", box_types: ["pr", "sealed"], design_count: 3, app_version: "1.2.0", site: "live" } },
    true,
  )!;
  const p = e.properties!;
  assert.equal(p.box_type, "pr");
  assert.equal(p.shape, undefined, "a value not in the list");
  assert.equal(p.driver, undefined, "a key not in the schema");
  assert.deepEqual(p.box_types, ["pr", "sealed"]);
  assert.equal(p.design_count, 3);
  assert.equal(p.app_version, "1.2.0");
});

test("context is checked on crash reports too", () => {
  const p = cleanEvent({ event: "$exception", properties: { box_types: ["pr", "my box"], design_count: -1, panel: "boxes", chart: "port", driver_source: "database", app_version: "a b" } }, true)!.properties!;
  assert.equal(p.box_types, undefined, "one bad member drops the list");
  assert.equal(p.design_count, undefined);
  assert.equal(p.app_version, undefined);
  assert.equal(p.panel, "boxes");
  assert.equal(p.chart, "port");
  assert.equal(p.driver_source, "database");
});

test("the export list matches the app's export formats", () => {
  assert.deepEqual([...EXPORT_FORMAT_IDS].sort(), EXPORT_FORMATS.map((f) => f.id).sort());
  assert.deepEqual(USAGE_EVENTS.export_done.format, EXPORT_FORMAT_IDS);
});

test("referrers become a bucket, never an address", () => {
  const own = "speakerboxgenius.com";
  assert.equal(referrerBucket("", own), "none");
  assert.equal(referrerBucket("https://old.reddit.com/r/diysound/comments/abc", own), "reddit");
  assert.equal(referrerBucket("https://www.diyaudio.com/community/threads/x.1/", own), "diyaudio");
  assert.equal(referrerBucket("https://www.google.co.uk/", own), "google");
  assert.equal(referrerBucket("https://example.org/page", own), "other");
  assert.equal(referrerBucket("not a url", own), "other");
  // The site's own pages by section (#1193): calculators, driver pages, guides, the rest.
  assert.equal(referrerBucket("https://speakerboxgenius.com/guides/x/", own), "site_guide");
  assert.equal(referrerBucket("https://speakerboxgenius.com/calculators/port-length/", own), "site_calculator");
  assert.equal(referrerBucket("https://speakerboxgenius.com/drivers/dayton-audio/rss315hfa-8/", own), "site_driver");
  assert.equal(referrerBucket("https://speakerboxgenius.com/drivers/", own), "site_driver");
  assert.equal(referrerBucket("https://speakerboxgenius.com/validation/", own), "site");
  assert.equal(referrerBucket("https://speakerboxgenius.com/calculators", own), "site", "only the section's own pages");
  assert.equal(referrerBucket("https://speakerboxgenius.com/", own), "landing");
  assert.equal(referrerBucket("https://speakerboxgenius.com/?home#examples", own), "landing");
  assert.equal(referrerBucket("https://speakerboxgenius.com/app/#z=x", own), "site");
  assert.equal(referrerBucket("https://notgoogle.example/", own), "other");
});

test("Do Not Track or Global Privacy Control turns everything off", () => {
  assert.ok(browserSaysNo({ globalPrivacyControl: true }));
  assert.ok(browserSaysNo({ doNotTrack: "1" }));
  assert.ok(browserSaysNo({}, { doNotTrack: "1" }));
  assert.ok(!browserSaysNo({ doNotTrack: "0" }));
  assert.ok(!browserSaysNo({}));
});

test("named events: warnings, settings and imports carry only listed values", () => {
  const w = cleanEvent({ event: "warning_shown", properties: { warning: "port", box_type: "vented", design: "Sub 1" } }, true)!.properties!;
  assert.deepEqual([w.warning, w.box_type, w.design], ["port", "vented", undefined]);
  const s = cleanEvent({ event: "setting_changed", properties: { key: "match", preset: "winisd" } }, true)!.properties!;
  assert.deepEqual([s.key, s.preset], ["match", "winisd"]);
  assert.equal(cleanEvent({ event: "setting_changed", properties: { key: "ampWatts", value: 350 } }, true)!.properties!.value, undefined, "setting values never leave");
  const f = cleanEvent({ event: "import_failed", properties: { kind: "winisd", reason: "Unexpected token < in JSON" } }, true)!.properties!;
  assert.equal(f.reason, undefined, "an error message is not a reason code");
  assert.equal(cleanEvent({ event: "share_used", properties: { action: "image_copy" } }, true)!.properties!.action, "image_copy");
});

test("every rule in the schema is a non-empty list or a known kind", () => {
  for (const [ev, props] of Object.entries(USAGE_EVENTS)) {
    for (const [k, rule] of Object.entries(props)) {
      const ok = rule === "count" || rule === "version" || (Array.isArray(rule) && rule.length > 0 && rule.every((v) => typeof v === "string"));
      assert.ok(ok, `${ev}.${k}`);
    }
  }
});

test("replay snapshots leave only with usage stats on, with the design stripped from the page address", () => {
  const snap = { event: "$snapshot", properties: { ...sdk, $snapshot_data: [{ type: 4, data: { href: "https://speakerboxgenius.com/app/#v2.design" } }] } };
  assert.equal(cleanEvent(snap, false), null);
  const e = cleanEvent(snap, true)!;
  assert.doesNotMatch(JSON.stringify(e), /#v2/);
});

test("a link from the MCP server is counted as ref mcp, and the tag is dropped from the address", () => {
  assert.equal(linkRef("?ref=mcp"), "mcp");
  assert.equal(linkRef("?a=1&ref=mcp"), "mcp");
  assert.equal(linkRef("?ref=substitutes"), "substitutes");
  assert.equal(withoutRef("?ref=substitutes"), "");
  assert.equal(linkRef("?ref=other"), null);
  assert.equal(linkRef(""), null);
  assert.equal(withoutRef("?ref=mcp"), "");
  assert.equal(withoutRef("?a=1&ref=mcp"), "?a=1");
  assert.ok(cleanEvent({ event: "app_opened", properties: { entry: "share_link", referrer: "mcp" } }, true)?.properties?.referrer === "mcp");
});

test("a traced curve is counted as an import of kind trace, for a way's data or an overlay; nothing else rides along", () => {
  for (const use of ["way-source", "overlay-response", "overlay-impedance"]) {
    const e = cleanEvent({ event: "import_done", properties: { kind: "trace", use, name: "MW13P-8 traced.frd" } }, true)!;
    assert.equal(e.properties!.kind, "trace");
    assert.equal(e.properties!.use, use);
    assert.equal(e.properties!.name, undefined, "the file name never leaves");
  }
  const f = cleanEvent({ event: "import_failed", properties: { kind: "trace", use: "way-source", reason: "unreadable" } }, true)!;
  assert.equal(f.properties!.reason, "unreadable");
});

test("noise is dropped: link-scanner rejections and dead clicks on a native select", () => {
  const scanner = "Non-Error promise rejection captured with value: Object Not Found Matching Id:1, MethodName:update, ParamCount:4";
  assert.equal(cleanEvent({ event: "$exception", properties: { $exception_list: [{ type: "UnhandledRejection", value: scanner }] } }, true), null);
  assert.equal(cleanEvent({ event: "$exception", properties: { $exception_values: [scanner] } }, false), null);
  assert.ok(cleanEvent({ event: "$exception", properties: { $exception_list: [{ value: "TypeError: x is undefined" }] } }, true), "real errors still pass");
  assert.equal(cleanEvent({ event: "$dead_click", properties: { $elements_chain: 'select:nth-child="2"nth-of-type="1";label:nth-child="1"' } }, true), null);
  assert.equal(cleanEvent({ event: "$dead_click", properties: { $elements: [{ tag_name: "select" }, { tag_name: "label" }] } }, true), null);
  assert.ok(cleanEvent({ event: "$dead_click", properties: { $elements_chain: 'svg:nth-child="2";div:nth-child="1"' } }, true), "other dead clicks pass");
  assert.ok(cleanEvent({ event: "$dead_click", properties: { $elements_chain: 'selection-box:nth-child="1"' } }, true), "only the select tag");
  assert.ok(cleanEvent({ event: "$rageclick", properties: { $elements_chain: 'select:nth-child="2"' } }, true), "rage clicks on a select still count");
});

test("noise is dropped: the browser's resize-loop notice, not errors that mention ResizeObserver (#1765)", () => {
  const report = (value: string) => ({ event: "$exception", properties: { $exception_list: [{ type: "Error", value }] } });
  assert.equal(cleanEvent(report("ResizeObserver loop completed with undelivered notifications."), true), null);
  assert.equal(cleanEvent(report("ResizeObserver loop limit exceeded"), false), null, "older browsers' wording");
  assert.ok(cleanEvent(report("ResizeObserver is not defined"), true), "a real ResizeObserver error still passes");
});

test("start launcher choice and returning visitor: listed values only", () => {
  const c = cleanEvent({ event: "start_choice", properties: { choice: "assistant", from: "first_visit" } }, true)!.properties!;
  assert.equal(c.choice, "assistant");
  assert.equal(c.from, "first_visit");
  assert.equal(cleanEvent({ event: "start_choice", properties: { choice: "demo", from: "logo" } }, true)!.properties!.from, "logo", "launcher opened from the header logo");
  const bad = cleanEvent({ event: "start_choice", properties: { choice: "something else", from: "a link" } }, true)!.properties!;
  assert.equal(bad.choice, undefined);
  assert.equal(bad.from, undefined);
  assert.equal(cleanEvent({ event: "start_choice", properties: { choice: "demo" } }, false), null, "only with usage stats on");
  const o = cleanEvent({ event: "app_opened", properties: { entry: "new", returning: "yes" } }, true)!.properties!;
  assert.equal(o.returning, "yes");
  assert.equal(cleanEvent({ event: "app_opened", properties: { returning: true } }, true)!.properties!.returning, undefined, "only yes/no text");
});

test("driver search: buckets and yes/no only, never the text", () => {
  const p = cleanEvent({ event: "driver_search", properties: { searched: "yes", results: "1-10", picked: "no", query: "rss315" } }, true)!.properties!;
  assert.deepEqual([p.searched, p.results, p.picked, p.query], ["yes", "1-10", "no", undefined]);
  assert.equal(cleanEvent({ event: "driver_search", properties: { results: 7 } }, true)!.properties!.results, undefined, "a count isn't a bucket");
});

test("clicks may say which area and part of the app they landed in, from the fixed lists only", () => {
  const r = cleanEvent({ event: "$rageclick", properties: { ui_area: "panel_boxes", ui_part: "number" } }, true)!.properties!;
  assert.deepEqual([r.ui_area, r.ui_part], ["panel_boxes", "number"]);
  assert.equal(cleanEvent({ event: "$autocapture", properties: { ui_area: "footer" } }, true)!.properties!.ui_area, "footer", "the app footer's links");
  const bad = cleanEvent({ event: "$dead_click", properties: { ui_area: "my design", ui_part: "Vb 40 L" } }, true)!.properties!;
  assert.deepEqual([bad.ui_area, bad.ui_part], [undefined, undefined]);
  assert.equal(cleanEvent({ event: "tab_viewed", properties: { tab: "boxes", ui_area: "header" } }, true)!.properties!.ui_area, undefined, "clicks only");
});

test("every ui_area / ui_part tag in the app is on the list", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { UI_AREAS, UI_PARTS } = await import("../src/telemetrySchema.ts");
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.tsx$/.test(f));
  const seen = { area: new Set<string>(), part: new Set<string>() };
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const m of src.matchAll(/data-ph-capture-attribute-ui_(area|part)="([^"]+)"/g)) seen[m[1] as "area" | "part"].add(m[2]!);
  }
  for (const a of seen.area) assert.ok((UI_AREAS as readonly string[]).includes(a), a);
  for (const p of seen.part) assert.ok((UI_PARTS as readonly string[]).includes(p), p);
  assert.ok(seen.area.size >= 20 && seen.part.size === 4, `${seen.area.size} areas, ${seen.part.size} parts`);
});

test("?internal=1 marks the owner's browser, ?internal=0 clears it; only internal: yes is sent", async () => {
  const { internalBrowser } = await import("../src/telemetrySchema.ts");
  const m = new Map<string, string>();
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  assert.equal(internalBrowser("", store), false);
  assert.equal(internalBrowser("?internal=1", store), true);
  assert.equal(internalBrowser("", store), true, "kept in this browser");
  assert.equal(internalBrowser("?internal=0", store), false);
  assert.equal(internalBrowser("?internal=1", null), false, "no storage: not marked");
  assert.equal(cleanEvent({ event: "$exception", properties: { internal: "yes" } }, false)!.properties!.internal, "yes");
  assert.equal(cleanEvent({ event: "$exception", properties: { internal: "maybe" } }, false)!.properties!.internal, undefined);
});

test("Checks events: only listed kinds and actions leave", () => {
  assert.deepEqual(cleanEvent({ event: "checks_opened", properties: { from: "marker" } }, true)!.properties, { from: "marker" });
  // #915: the next-step line's button carries its step number and nothing else.
  assert.deepEqual(cleanEvent({ event: "journey_step", properties: { step: "3", text: "Protect" } as never }, true)!.properties, { step: "3" });
  assert.deepEqual(cleanEvent({ event: "checks_opened", properties: { from: "journey" } }, true)!.properties, { from: "journey" });
  const a = cleanEvent({ event: "check_action", properties: { kind: "port", action: "chart", id: "port:w1:d2" } }, true)!.properties!;
  assert.deepEqual(a, { kind: "port", action: "chart" });
  assert.equal(cleanEvent({ event: "check_accepted", properties: { kind: "my issue", undo: "no" } }, true)!.properties!.kind, undefined);
});

test("build_option carries only the Build page's listed options (#1001)", () => {
  for (const option of ["mount_rear", "flush", "pr_mount_rear", "pr_flush", "sheet_preset", "vent_wall", "vent_xy"]) assert.equal(cleanEvent({ event: "build_option", properties: { option } }, true)!.properties!.option, option);
  assert.equal(cleanEvent({ event: "build_option", properties: { option: "sheet 2440x1220" } }, true)!.properties!.option, undefined, "a sheet size never leaves");
});

test("chart_viewed carries the System Filter chart (#1012)", () => {
  assert.equal(cleanEvent({ event: "chart_viewed", properties: { chart: "filter" } }, true)!.properties!.chart, "filter");
});

test("chart_viewed carries System's off-axis charts picked from a title menu (#1021)", () => {
  for (const chart of ["spin", "dir_hor", "dir_ver", "off_axis"]) assert.equal(cleanEvent({ event: "chart_viewed", properties: { chart } }, true)!.properties!.chart, chart);
});

test("System's Schematic chart (#1273): chart_viewed carries it; a part's jump is its own event", () => {
  assert.equal(cleanEvent({ event: "chart_viewed", properties: { chart: "schematic" } }, true)!.properties!.chart, "schematic");
  assert.equal(cleanEvent({ event: "schematic_jump", properties: {} }, true)!.event, "schematic_jump");
});

test("#1345: section_opened names the kind of fold row; chart_option the chart and the option, nothing else", () => {
  assert.equal(cleanEvent({ event: "section_opened", properties: { id: "way_alignment" } }, true)!.properties!.id, "way_alignment");
  assert.equal(cleanEvent({ event: "section_opened", properties: { id: "something typed" } }, true)!.properties!.id, undefined);
  const e = cleanEvent({ event: "chart_option", properties: { chart: "excursion", option: "v" } }, true)!;
  assert.deepEqual([e.properties!.chart, e.properties!.option], ["excursion", "v"]);
  assert.equal(cleanEvent({ event: "chart_option", properties: { chart: "system_spl", option: "nulls" } }, true)!.properties!.option, "nulls");
});

test("#1326: errors kept for an SDK that never loads stop at a cap, and a failed load lets go of them", async () => {
  const list: number[] = [];
  for (let i = 0; i < 500; i++) pushCapped(list, i, 50);
  assert.equal(list.length, 50);
  assert.deepEqual(list.slice(0, 3), [0, 1, 2], "the first ones are kept");
  // telemetry.ts reads import.meta.env at load, so its start-up is checked by reading it.
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/telemetry.ts", import.meta.url), "utf8");
  const fail = src.slice(src.lastIndexOf("} catch {"));
  assert.match(fail, /removeEventListener\("error", onError\)/);
  assert.match(fail, /removeEventListener\("unhandledrejection", onRejection\)/);
  assert.match(fail, /early\.length = 0/);
  assert.doesNotMatch(src, /early\.push\(/, "every early error goes through the cap");
});

test("a pick from Find similar drivers and a nudge burst pass the filter with their buckets only (#1599, #1600)", () => {
  assert.equal(cleanEvent({ event: "driver_set", properties: { source: "similar", slot: "main" } }, true)?.properties?.source, "similar");
  const e = cleanEvent({ event: "value_nudged", properties: { modifier: "shift", editor: "ts", value: 12.5, field: "fs" } }, true)!;
  assert.deepEqual([e.properties!.modifier, e.properties!.editor, e.properties!.value, e.properties!.field], ["shift", "ts", undefined, undefined]);
  for (const r of ["site_calculator", "site_driver", "site_guide", "substitutes"]) {
    assert.equal(cleanEvent({ event: "app_opened", properties: { entry: "share_link", referrer: r } }, true)?.properties?.referrer, r);
  }
});

test("a built crossover: once per build, with its goal, ways, a time range and whether it was kept; never figures or parts (#1237)", async () => {
  const { msBucket, setBuilt, takeBuilt } = await import("../src/builtCrossover.ts");
  const e = cleanEvent({ event: "crossover_built", properties: { goal: "wide", ways: 3, ms: "1000-2999", kept: "yes", C1: 4.7, onAxis: 1.6 } }, true)!;
  assert.deepEqual(e.properties, { goal: "wide", ways: 3, ms: "1000-2999", kept: "yes" });
  assert.equal(cleanEvent({ event: "crossover_built", properties: { goal: "loudest", ms: "1234" } }, true)!.properties!.goal, undefined);
  assert.deepEqual([0, 999, 1000, 2999.6, 3000, 9899, 10_000].map(msBucket), ["0-999", "0-999", "1000-2999", "1000-2999", "3000-9999", "3000-9999", "10000"]);
  for (const ms of USAGE_EVENTS.crossover_built.ms) assert.equal(cleanEvent({ event: "crossover_built", properties: { ms } }, true)!.properties!.ms, ms);
  // Kept is asked when it is sent, not when it was built; then nothing waits any more.
  let there = true;
  setBuilt({ goal: "balanced", from: "parts", locks: 2, tilted: true, ways: 2, ms: 1500, kept: () => there });
  there = false;
  assert.deepEqual(takeBuilt(), { goal: "balanced", from: "parts", locks: 2, tilt: "tilted", ways: 2, ms: "1000-2999", kept: "no" });
  assert.equal(takeBuilt(), null);
});
