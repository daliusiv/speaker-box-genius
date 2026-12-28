/**
 * What the app's anonymous usage stats and crash reports may contain (telemetry.ts). Every event, every
 * property and every text value is on a fixed list here; anything else is dropped in the browser before it
 * leaves. So names, values you type, file contents and the design after the `#` can't be sent, even by
 * mistake in a later change. Kept free of PostHog imports so it can be tested in Node. See /privacy/.
 */
import type { DesignKind, Settings, ShapeKind } from "./state.ts";
import type { LimitKind } from "./sim.ts";
import type { CompatPreset } from "./compat.ts";
import type { SubmissionKind } from "../../db-tools/src/submission.ts";
import type { PanelId } from "./PanelTabs.tsx";
import type { ChartId } from "./App.tsx";
import type { ImportKind, ImportUse } from "./formats/imports.ts";
import { scrubValue } from "./errorScrub.ts";

/** A list that must name every member of T: a new box type, tab or chart fails the type check until it's added. */
const all =
  <T extends string>() =>
  <const L extends readonly T[]>(list: L & (Exclude<T, L[number]> extends never ? unknown : { missing: Exclude<T, L[number]> })) =>
    list;

export const BOX_TYPES = all<DesignKind>()(["sealed", "vented", "pr", "bandpass", "line", "ib", "ob"]);
export const SHAPES = all<ShapeKind>()(["box", "wedge", "cylinder", "sphere", "frustum"]);
export const PANELS = all<PanelId>()(["driver", "boxes", "signal", "build", "settings"]);
export const CHARTS = all<ChartId>()(["excursion", "pr", "port", "maxspl", "power", "impedance", "za", "delay", "transient", "pressure", "air"]);
/** "trace": a curve read off a datasheet chart in the tracer (the picture itself never leaves the browser). */
/** "database-curves": a way given its driver's traced datasheet curves from the database (#1085). */
export const IMPORT_KINDS = [...all<ImportKind>()(["project", "winisd", "hornresp", "measurement", "xsim"]), "trace", "database-curves"] as const;
/** "way-source": a way's response data in a multi-way speaker. */
export const IMPORT_USES = [...all<ImportUse>()(["measure-driver", "overlay-impedance", "overlay-response", "driver-on-baffle"]), "way-source"] as const;
/** `EXPORT_FORMATS` ids (formats/registry.ts); a test keeps the two lists equal. */
export const EXPORT_FORMAT_IDS = ["browser", "json", "csv", "wpr", "wdr", "hornresp", "spice", "baffle-frd", "sim-frd", "speaker-frd", "dsp", "workshop-pack", "cut-list", "parts-csv", "freecad"] as const;
/**
 * "mcp": a share link made by the MCP server for an AI assistant (`?ref=mcp`, see linkRef). "substitutes": a driver
 * page's Substitutes "Compare in the app" link (`?ref=substitutes`, #1599). "landing": the home page at /.
 * "site_calculator" / "site_driver" / "site_guide": a calculator, a driver page or a guide of this site (#1193);
 * "site": any other page of it.
 */
export const REFERRERS = ["reddit", "diyaudio", "google", "landing", "site", "site_calculator", "site_driver", "site_guide", "mcp", "substitutes", "other", "none"] as const;
export const SETTING_KEYS = all<keyof Settings>()([
  "units", "air", "airConditions", "velocity", "excursion", "rg", "thermalLimit", "ampVolts", "ampAmps", "ampWatts", "signal",
  "inductance", "losses", "portCompression", "lineSpl", "portModel", "endCorrection", "leakage", "driveModel", "coneLoad",
  "coilTemp_C", "coilMode", "ambient_C", "heatBand", "portLimit_ms", "prCaution_pct", "alignments", "airLimit_pct", "airInMaxSpl", "airFill", "f3From", "qaVolume", "ventPlacement",
]);
export const MATCH_PRESETS = all<CompatPreset>()(["default", "winisd", "hornresp", "vituixcad"]);
/** Limits shown as over in the summary (sim.ts LimitKind), plus Xmax reached only in the deep bass, and past Xmax below the floor with no high-pass. */
export const WARNINGS = [...all<LimitKind>()(["xmax", "pr", "port", "air"]), "xmax_deep", "xmax_below"] as const;
/** What a check (Checks panel) is about: the limits so far; each new kind of issue adds its own. */
export const CHECK_KINDS = [
  ...WARNINGS,
  "port_fit", "port_flare", "chamber", "cutout_off", "frame_overlap", "driver_clearance", "cut_list", "box_3d", "box_no_room", "driver_below_divider", "cutout_small", "section_small", "section_driver_out", "cabinet_spare", "cabinet_short", "front_short", "cabinet_passage", "passage_tuned", "box_overlap", "way_shares_air", "way_left_out", "vent_moved", "vent_tube", "vent_overlap", "vent_off_wall",
  "missing_ts", "no_crossover", "piston", "le_dome", "network", "stuffing_pack", "stuffing_tuning", "parts_rating", "line_fold",
  "xo_gap", "levels", "xo_problem", "sum_dip", "xo_excursion", "xmax_ref", "hard_load", "curves_updated", "rated", "model_only",
] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
/** What was done from a check: its action buttons, Accept and taking an acceptance back. */
export const CHECK_ACTIONS = ["chart", "highpass", "drive", "pr_box", "show_box", "show_build", "show_driver", "show_system", "way_files", "way_trace", "fit_port", "fix_first", "fix_drive", "fix_design", "use_box", "use_vb", "set_height", "solve_depth", "reset_places", "make_section", "move_way", "add_box", "use_curves", "rated_drive", "show_maxspl", "cross_at", "invert"] as const;
/** Why a file didn't open: the kind of failure, never the message or the file. */
export const SUBMISSION_KINDS = all<SubmissionKind>()(["driver", "passive-radiator"]);
export const IMPORT_FAILURES = ["unknown_type", "not_project", "unreadable", "subckt", "shared", "not_ladder", "bank", "too_big", "one_way", "no_drivers"] as const;

/** What a property may hold: one of a list, a list of those, a small count, or the app's version text. */
export type Rule = readonly string[] | { readonly listOf: readonly string[] } | "count" | "version";

/** Named usage events and the properties each may carry (telemetry.ts `track`). */
export const USAGE_EVENTS = {
  // returning: this browser opened the app before (a yes/no from the app's own "visited" mark; no id).
  app_opened: { entry: ["new", "share_link", "shared_results", "resume"], referrer: REFERRERS, returning: ["yes", "no"] },
  // The Start a new project launcher: which tile, or closed; shown on a first visit or from New.
  start_choice: { choice: ["driver", "speaker", "assistant", "demo", "closed", "recent", "open_file"], from: ["first_visit", "new", "logo"] },
  design_added: { box_type: BOX_TYPES },
  // "similar": picked from Find similar drivers (#1599); "database": any other pick from the database.
  driver_set: { source: ["database", "similar", "import", "measured", "paste"], slot: ["main", "compare"] },
  pr_set: { source: ["database"], count: "count" },
  import_done: { kind: IMPORT_KINDS, use: IMPORT_USES },
  import_failed: { kind: IMPORT_KINDS, use: IMPORT_USES, reason: IMPORT_FAILURES },
  export_done: { format: EXPORT_FORMAT_IDS, cabinet: ["all", "part", "none"] },
  share_used: { action: ["link", "markdown", "bbcode", "image_download", "image_copy", "native"] },
  tool_opened: { tool: ["assistant", "measure", "baffle_frd", "program", "open_window", "export_window", "add_way", "crossover", "way_source", "crossover_layout", "crossover_parts"] },
  tab_viewed: { tab: PANELS },
  // The driver list closed: whether it was searched or filtered, a bucket of how many matched (never the text), picked or not.
  driver_search: { searched: ["yes", "no"], results: ["0", "1-10", "11+"], picked: ["yes", "no"] },
  // How a box's tuning was set: typed in its Fb field, dragged on the response chart, or with the
  // chart editor's Fb slider (#1548).
  tuning_set: { via: ["field", "chart", "slider"], box_type: BOX_TYPES },
  // A number nudged with ↑/↓ (#1600): one per burst of steps on one box (its undo step), with Shift, Alt or
  // neither, in a T/S value or any other number box. Never the number or which box.
  value_nudged: { modifier: ["none", "shift", "alt"], editor: ["field", "ts"] },
  // An EQ point or the high-pass moved with a chart editor slider (#1548): one per drag.
  eq_set: { via: ["slider"], kind: ["eq", "hp"] },
  // Size all, and for which goal (the driver-load toast's "Size boxes for it" is Balanced).
  size_all: { goal: ["balanced", "compact", "deep", "tuning"] },
  // Which box a way puts in the speaker was picked: on its Boxes tab (a box card), or a System way card. "build": older versions picked it in Build too.
  box_in_speaker: { from: ["way", "build", "system"] },
  // "response": a desktop chart slot switched to the response chart.
  chart_viewed: { chart: [...CHARTS, "response", "directivity", "filter", "spin", "dir_hor", "dir_ver", "off_axis", "schematic"] },
  // Less clutter (#1345): a fold row opened by hand (the way card's Crossover and Alignment, a Parts way), and an option
  // picked in a chart header (the excursion and Max SPL "Show" pickers, System Response's toggle chips).
  section_opened: { id: ["way_crossover", "way_alignment", "parts_way"] },
  chart_option: { chart: ["excursion", "maxspl", "system_spl"], option: ["x", "pct", "vol", "v", "a", "f", "spl", "volts", "amps", "watts", "phase", "nulls", "targets", "variants"] },
  // Build crossover or Tune parts pressed (#1237, #590): its goal, which of the two, how many parts were locked, if a tilt was aimed at, how long the tune took (a range, ms), and whether the parts were still there at the
  // next build, share, export or as the page was left. Never the parts or the figures.
  crossover_built: { goal: ["balanced", "flat", "wide", "even", "amp", "textbook"], from: ["textbook", "parts"], locks: "count", tilt: ["flat", "tilted"], ways: "count", ms: ["0-999", "1000-2999", "3000-9999", "10000"], kept: ["yes", "no"] },
  // Crossover variants (#587): one kept, picked (Before tune by itself) or deleted, and how many were saved. Never what is in them.
  variant_used: { action: ["save", "switch", "delete", "before"], saved: "count" },
  // A part clicked on System's Schematic chart, to go to its field on the way's card (#1273).
  schematic_jump: {},
  setting_changed: { key: [...SETTING_KEYS, "match", "charts_per_row", "low_pass", "reset", "snap_values"], preset: MATCH_PRESETS, series: ["off", "E12", "E24", "E48"] },
  warning_shown: { warning: WARNINGS, box_type: BOX_TYPES },
  // Checks: the panel opened (from a marker beside a value, the badge, or a toast's Show), an issue's button used, an issue accepted or taken back.
  checks_opened: { from: ["marker", "badge", "toast", "journey"] },
  // The next-step line's button (#915): which step was pressed, never what the design is.
  journey_step: { step: ["2", "3", "4", "5", "6"] },
  check_action: { kind: CHECK_KINDS, action: CHECK_ACTIONS },
  check_accepted: { kind: CHECK_KINDS, undo: ["yes", "no"] },
  // Build (#837): a driver mounted from behind, or flush in a recess; the 3D view opened, or turned by hand (once each per session).
  build_option: { option: ["mount_rear", "flush", "pr_mount_rear", "pr_flush", "sheet_preset", "solve_depth", "solve_height", "solve_none", "built_as_main", "built_as_section", "built_as_box", "vent_wall", "vent_xy", "port_bend"] },
  view_3d: { action: ["opened", "rotated"] },
  submit_opened: { kind: SUBMISSION_KINDS },
  submit_sent: { kind: SUBMISSION_KINDS },
} as const satisfies Record<string, Record<string, Rule>>;

export type UsageEvent = keyof typeof USAGE_EVENTS;
type Value<R> = R extends readonly (infer V)[] ? V : R extends { listOf: readonly (infer V)[] } ? V[] : R extends "count" ? number : string;
/** The properties an event takes, typed from the schema above. */
export type UsageProps<E extends UsageEvent> = { [K in keyof (typeof USAGE_EVENTS)[E]]?: Value<(typeof USAGE_EVENTS)[E][K]> };

/** Sent with every event, crash reports included: which build, and a summary of what's open (never the design). */
export const CONTEXT = {
  app_version: "version",
  site: ["live", "preview"],
  box_types: { listOf: BOX_TYPES },
  design_count: "count",
  // How many ways the speaker has (1 = one driver).
  ways: "count",
  driver_source: ["database", "custom", "none"],
  panel: PANELS,
  chart: CHARTS,
  // The site owner's own browser (opened once with ?internal=1), so his testing can be left out of the stats.
  internal: ["yes"],
} as const satisfies Record<string, Rule>;

/**
 * `?internal=1` marks this browser as the owner's (kept in this browser), `?internal=0` clears it.
 * Returns whether it's marked. The flag never leaves the browser except as `internal: "yes"`.
 */
export function internalBrowser(search: string, store: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null): boolean {
  const q = new URLSearchParams(search).get("internal");
  try {
    if (q === "1") store?.setItem("sbg.internal", "1");
    if (q === "0") store?.removeItem("sbg.internal");
    return store?.getItem("sbg.internal") === "1";
  } catch {
    return false;
  }
}

export type Context = { [K in keyof typeof CONTEXT]?: Value<(typeof CONTEXT)[K]> };

/**
 * Where a click landed, named by the area and part of the app (`data-ph-capture-attribute-ui_area` /
 * `…-ui_part` on the elements; the nearest one wins), since clicks carry no text or attributes (#636).
 */
export const UI_AREAS = [
  "journey",
  "header", "power_bar", "library", "assistant", "footer",
  ...PANELS.map((p) => `panel_${p}` as const),
  ...[...CHARTS, "response" as const].map((c) => `chart_${c}` as const),
] as const;
export const UI_PARTS = ["number", "section", "select", "logo"] as const;
const CLICK_RULES: Record<string, Rule> = { ui_area: UI_AREAS, ui_part: UI_PARTS };
const CLICK_EVENTS = new Set(["$autocapture", "$rageclick", "$dead_click"]);

/** PostHog's own events allowed out with usage stats on: clicks (text masked), heatmaps, frustration clicks, page speed. */
export const SDK_EVENTS = new Set(["$autocapture", "$rageclick", "$dead_click", "$$heatmap", "$web_vitals", "$snapshot"]);

/** Unprefixed keys the SDK itself puts on every event (the project token, the cookieless placeholder id). */
const SDK_KEYS = new Set(["token", "distinct_id"]);

function fits(rule: Rule, v: unknown): boolean {
  if (rule === "count") return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1000;
  if (rule === "version") return typeof v === "string" && /^[\w.+-]{1,40}$/.test(v);
  if (Array.isArray(rule)) return typeof v === "string" && rule.includes(v);
  const of = (rule as { listOf: readonly string[] }).listOf;
  return Array.isArray(v) && v.length <= 20 && v.every((x) => typeof x === "string" && of.includes(x));
}

type Outgoing = { event: string; properties?: Record<string, unknown> };

/**
 * Errors no visitor ever saw:
 * - link scanners (Outlook Safe Links / Defender) open an emailed link in a headless browser and leave
 *   this non-Error rejection behind (#585);
 * - the browser's notice that a resize led to another one, which it puts off to the next frame (#1765).
 */
const NOISE_ERRORS = [/Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+/, /^ResizeObserver loop /];

function isNoiseError(p: Record<string, unknown>): boolean {
  const list = Array.isArray(p.$exception_list) ? p.$exception_list.map((x) => (x as { value?: unknown } | null)?.value) : [];
  const values = [...(Array.isArray(p.$exception_values) ? p.$exception_values : []), ...list];
  return values.some((v) => typeof v === "string" && NOISE_ERRORS.some((r) => r.test(v)));
}

/** A dead click on a native <select>: its list opens outside the page, so the click looks like it did nothing (#636). */
function isSelectDeadClick(p: Record<string, unknown>): boolean {
  if (typeof p.$elements_chain === "string") return /^select(?=[.:;]|$)/.test(p.$elements_chain);
  const first = Array.isArray(p.$elements) ? (p.$elements[0] as { tag_name?: unknown } | undefined) : undefined;
  return first?.tag_name === "select";
}

/**
 * The event as it may leave the browser, or null to drop it. Crash reports always pass (unless the
 * browser asked not to be tracked, handled in telemetry.ts); everything else only with usage stats on
 * and only if listed; known noise (link-scanner errors, resize notices, dead clicks on a native select) is dropped. Properties: PostHog's own `$…` ones and SDK_KEYS pass, ours must fit their rule.
 * Every string then loses any `#…` design part (errorScrub.ts).
 */
export function cleanEvent<T extends Outgoing>(e: T | null | undefined, usage: boolean): T | null {
  if (!e) return null;
  const named = Object.hasOwn(USAGE_EVENTS, e.event);
  if (e.event !== "$exception" && !(usage && (named || SDK_EVENTS.has(e.event)))) return null;
  if (e.event === "$exception" && isNoiseError(e.properties ?? {})) return null;
  if (e.event === "$dead_click" && isSelectDeadClick(e.properties ?? {})) return null;
  const rules: Record<string, Rule> = { ...CONTEXT, ...(named ? USAGE_EVENTS[e.event as UsageEvent] : {}), ...(CLICK_EVENTS.has(e.event) ? CLICK_RULES : {}) };
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e.properties ?? {})) {
    if (k.startsWith("$") || SDK_KEYS.has(k)) props[k] = v;
    else if (Object.hasOwn(rules, k) && fits(rules[k]!, v)) props[k] = v;
  }
  return { ...e, properties: scrubValue(props) };
}

/** Where a visitor came from, as a bucket only: never the address itself. */
export function referrerBucket(referrer: string, ownHost: string): (typeof REFERRERS)[number] {
  if (!referrer) return "none";
  let host: string;
  let path: string;
  try {
    ({ hostname: host, pathname: path } = new URL(referrer));
    host = host.toLowerCase();
  } catch {
    return "other";
  }
  if (host === ownHost && path === "/") return "landing"; // the landing page at / (the app is at /app/)
  // From one of the site's own pages, bucketed by its section (never the address).
  if (host === ownHost) {
    if (path.startsWith("/calculators/")) return "site_calculator";
    if (path.startsWith("/drivers/")) return "site_driver";
    if (path.startsWith("/guides/")) return "site_guide";
    return "site";
  }
  if (host === "reddit.com" || host.endsWith(".reddit.com") || host === "redd.it") return "reddit";
  if (host === "diyaudio.com" || host.endsWith(".diyaudio.com")) return "diyaudio";
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return "google";
  return "other";
}

/** A share link's own tag of where it was made (`?ref=mcp` from the MCP server, `?ref=substitutes` from a driver page's Substitutes), or null. */
export function linkRef(search: string): "mcp" | "substitutes" | null {
  const ref = new URLSearchParams(search).get("ref");
  return ref === "mcp" || ref === "substitutes" ? ref : null;
}

/** The query without the link tag, so a link copied from the address bar isn't counted again. */
export function withoutRef(search: string): string {
  const q = new URLSearchParams(search);
  q.delete("ref");
  const rest = q.toString();
  return rest ? `?${rest}` : "";
}

/** The browser asked not to be tracked: Do Not Track or Global Privacy Control. Nothing is sent then, crash reports included. */
export function browserSaysNo(nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean }, win?: { doNotTrack?: string | null }): boolean {
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1" || nav.doNotTrack === "yes" || win?.doNotTrack === "1";
}

/** Add to a list that waits for the usage SDK, up to `max`: an SDK that never loads must not grow it for the page's life (#1326). */
export function pushCapped<T>(list: T[], item: T, max: number): void {
  if (list.length < max) list.push(item);
}
