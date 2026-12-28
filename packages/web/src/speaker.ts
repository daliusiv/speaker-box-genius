/**
 * Multi-way speakers: 2–5 ways in one project.
 *
 * The project (AppState) keeps today's top level as way 0, the lowest way, plus every shared
 * field; the other ways' box-simulator fields sit in the `speaker` block, which every project has
 * (one way included). Links and files from before v2 have none and become a one-way speaker when
 * read (state.ts fromOneWay); an older app opening a newer link sees way 0 alone, without its
 * crossover parts.
 *
 * Screens never deal with the block. They get a view: the project with the selected way's
 * fields on top (viewOf), and whatever they hand back is turned into the project again
 * (canonical). A view of way k > 0 swaps way 0 and way k and says so in `speaker.viewWay`, so a
 * view is itself a whole project and can't lose a way, whatever a screen does with it.
 */
import type { Curve, Part, PassiveBranch } from "@sbg/engine";
import { packCurve, unpackCurve } from "./curveCodec.ts";
import { DEFAULT_STATE, type AppState, type DesignState } from "./state.ts";

/** Fields each way has its own of: the driver, its count and wiring, boxes, overlays. */
export const WAY_KEYS = [
  "driverName",
  "driverBrand",
  "driverOrigin",
  "nominal_ohms",
  "ts",
  "le_mh",
  "l2_mh",
  "r2_ohm",
  "semi",
  "fdd",
  "xmax_mm",
  "pe_w",
  "rth_k_w",
  "tmax_C",
  "dvc",
  "drivers",
  "wiring",
  "isobaric",
  "isoCoils",
  "designs",
  "volume",
  "measured",
  "compare",
] as const satisfies readonly (keyof AppState)[];

/** Fields the whole speaker shares: one drive (one amplifier), settings, room, baffle, input filters. */
export const SHARED_KEYS = ["v", "power", "drive", "volts", "settings", "roomGain", "baffle", "highPass", "lowPass", "eq", "build"] as const satisfies readonly (keyof AppState)[];

export type WayKey = (typeof WAY_KEYS)[number];
export type WayState = Pick<AppState, WayKey>;

/** A way's level trim (dB): wide enough for files measured at another distance or drive (XSim designs carry +23 dB). */
export const LEVEL_DB_RANGE = [-40, 40] as const;

/**
 * What a way does, lowest first. "driver" is any driver whose job isn't set ("Not sure", a
 * car-audio or other driver, typed T/S): it sits where a woofer does.
 */
export const WAY_ROLES = ["subwoofer", "woofer", "driver", "midbass", "fullrange", "mid", "tweeter", "supertweeter"] as const;
export type WayRole = (typeof WAY_ROLES)[number];
export const ROLE_NAME: Record<WayRole, string> = { subwoofer: "Subwoofer", woofer: "Woofer", driver: "Driver", midbass: "Mid-bass", fullrange: "Full-range", mid: "Mid", tweeter: "Tweeter", supertweeter: "Super-tweeter" };
/** Low to high; a driver ranks with a woofer. */
const RANK: Record<WayRole, number> = { subwoofer: 0, woofer: 1, driver: 1, midbass: 2, fullrange: 3, mid: 4, tweeter: 5, supertweeter: 6 };
/** A database driver type's role: what a way with that driver is called. */
export function roleOfType(type: string | undefined): WayRole {
  switch (type) {
    case "subwoofer":
      return "subwoofer";
    case "woofer":
      return "woofer";
    case "midbass":
      return "midbass";
    case "full-range":
      return "fullrange";
    case "midrange":
      return "mid";
    case "tweeter":
      return "tweeter";
    default:
      return "driver";
  }
}

/** A way's crossover-side fields. Later steps add the source, network, level and placement. */
export interface WayXo {
  id: string;
  role: WayRole;
  /** The box design that feeds this way's simulated source (id in its own designs); null = the first that's on. */
  inSpeaker: string | null;
  /** 2.5-way: the way whose box this one shares (its id), or null. */
  sharesBoxWith: string | null;
  /** One cabinet: the way whose box this one is built inside, as a chamber (its id), or null = its own box. */
  chamberIn: string | null;
  /** The chamber's shape: a shelf across the cabinet, or a box inside the box; null = picked for the design (chamber.ts). */
  chamberShape: ChamberShape | "main" | null;
  /** The passive network from the amplifier to the driver(s), as a ladder (engine circuit/parts.ts). */
  network: Part[];
  /** Level trim (dB, ≤ 0 in practice: an L-pad's job, before parts exist for it). */
  level_db: number;
  /** Polarity inverted (wired the other way round). */
  invert: boolean;
  /** Where the way's response comes from. */
  source: WaySource;
  /** Where the way's (first) driver sits on the baffle (cm from left, from top); null = the default layout. */
  x_cm: number | null;
  y_cm: number | null;
  /** Two drivers (MTM): centre-to-centre distance (cm), one either side of y; null = touching frames. */
  spacing_cm: number | null;
  /** Acoustic centre behind the baffle (mm); null = estimated from the driver. */
  offset_mm: number | null;
}

/**
 * A way's response data: simulated from its box (joined to the maker's FRD above the splice when
 * one is loaded), the maker's files (datasheet), or the user's own (measured). Files are ids in
 * `speaker.files`.
 */
export interface WaySource {
  kind: "sim" | "datasheet" | "measured";
  /** Simulated: where the box sim hands over to the FRD (Hz); null = ka ≈ 1. */
  splice_hz: number | null;
  frd: string | null;
  zma: string | null;
  /** What the FRD was measured on: half space, an IEC baffle, a test box (W × H cm), or this speaker (our baffle not applied). */
  measuredOn: "half" | "iec" | "speaker" | { box_w_cm: number; box_h_cm: number };
  /**
   * Where the way's phase comes from: "minimum" (worked out from the level; the Layout offset applies),
   * "file" (the file's own phase, measured on the driver's own axis as makers and VituixCAD do; the
   * Layout places the driver), or "timed" (measured on this speaker with a timing reference from one
   * mic position on the listening axis: the phase has the time of flight, the Layout isn't added).
   */
  phase: WayPhase;
  /** Off-axis data; absent = simulated (a piston the size of the cone on the cabinet). */
  offAxis?: OffAxisSource;
  /**
   * The database's traced curves this way was given ("<driver id>#<hash>", #1085). Kept after the
   * user swaps in their own files, so picking the same driver again doesn't put them back.
   */
  db?: string;
}

export type WayPhase = "minimum" | "file" | "timed";

/**
 * A way's off-axis curves: the maker's few angles (the rest from a piston fitted to them) or a
 * polar set measured every 10° (missing angles mirrored from the other side when `mirror`).
 * Files are FRD ids in `speaker.files`; angles in degrees, + = right (horizontal) or up (vertical).
 */
export interface OffAxisSource {
  kind: "maker" | "polar";
  files: { id: string; plane: "hor" | "ver"; deg: number }[];
  mirror: boolean;
  /** "speaker": measured on this speaker (has its cabinet: the cabinet model isn't added); "half": on an infinite baffle. */
  measuredOn: "speaker" | "half";
}

/** Most off-axis files one way can have (two planes, every 10°, both sides). */
export const MAX_POLAR_FILES = 72;

export type ChamberShape = "shelf" | "box";
/** Roles that can be built as a chamber in another way's box. */
export const CHAMBER_ROLES: readonly WayRole[] = ["midbass", "fullrange", "mid"];

export const DEFAULT_SOURCE: WaySource = { kind: "sim", splice_hz: null, frd: null, zma: null, measuredOn: "half", phase: "minimum" };

/** A way's response data in a word or two: the "Response" chip on System's way card and the way's Driver card. */
export const sourceLabel = (s: WaySource): string =>
  s.kind === "sim" ? (s.frd ? "Simulated + datasheet" : "Simulated") : s.kind === "datasheet" ? "Datasheet" : "Measured";

/** `sourceLabel` for a closed field, where the long name would be cut (#1725 item 27). */
export const sourceShort = (s: WaySource): string => (s.kind === "sim" && s.frd ? "Sim + data" : sourceLabel(s));

export const MAX_PARTS = 12;

/** A way's crossover side with nothing set yet. */
export function newWayXo(id: string, role: WayRole): WayXo {
  return { id, role, inSpeaker: null, sharesBoxWith: null, chamberIn: null, chamberShape: null, network: [], level_db: 0, invert: false, source: { ...DEFAULT_SOURCE }, x_cm: null, y_cm: null, spacing_cm: null, offset_mm: null };
}

const PART_KINDS = ["R", "L", "C", "RC", "RCp", "RLC", "RLCp"] as const;

/** A part from a link or file: known kind and position, values in range, or null. */
function partFrom(raw: unknown): Part | null {
  if (!isObj(raw) || (raw.pos !== "series" && raw.pos !== "shunt") || !PART_KINDS.includes(raw.kind as Part["kind"])) return null;
  const p: Part = { pos: raw.pos, kind: raw.kind as Part["kind"] };
  const val = (k: "R" | "L" | "C" | "rL" | "rating", hi: number) => {
    const v = raw[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= hi) p[k] = v;
  };
  val("R", 1e5);
  val("L", 1e3);
  val("C", 1e5);
  val("rL", 100);
  val("rating", 1e4);
  if (raw.off === true) p.off = true;
  if (raw.lock === true) p.lock = true;
  return p;
}

/** The name of the crossover from before the last tune or build. */
export const BEFORE = "Before tune";
/** The Crossover card's settings a variant holds. What isn't one of a crossover's own (Snap values, the parts' amplifier, a measured overlay) stays the speaker's. */
export const VARIANT_SETTINGS = ["preset", "points", "goal", "minZ", "pad", "tilt", "judge", "step"] as const;

/** A way was removed: its parts go from every variant, which is then marked as saved with other ways. */
function variantsLessWay(v: Variants | undefined, id: string): Variants | undefined {
  if (!v) return v;
  const cut = (x: Variant): Variant => {
    if (!x.ways[id]) return x;
    const { [id]: _, ...ways } = x.ways;
    return { ...x, ways, mixed: true };
  };
  return { ...v, saved: v.saved.map(cut), ...(v.before ? { before: cut(v.before) } : {}) };
}

const MAX_NAME = 24;
/**
 * Read from a link or file at most. Save as new variant stops at four, but each build made from Before tune adds one
 * more, so this is far above what anyone gets to: it only bounds a link made to be huge.
 */
const MAX_VARIANTS = 50;

/** The kept crossovers from a link or file: broken ones, and parts for ways the speaker doesn't have, are left out. */
function variantsFrom(raw: unknown, ways: readonly WayXo[]): Variants | null {
  if (!isObj(raw)) return null;
  const taken = new Set<string>();
  const nameFrom = (v: unknown, or: string) => {
    let name = (typeof v === "string" ? v.trim().slice(0, MAX_NAME).trim() : "") || or;
    for (let n = 1; taken.has(name); n++) name = `Variant ${n}`;
    taken.add(name);
    return name;
  };
  const name = nameFrom(raw.name, "Variant 1");
  const one = (v: unknown, or: string): Variant | null => {
    if (!isObj(v) || !isObj(v.ways)) return null;
    const own = v.ways;
    const kept = ways.flatMap((w) => {
      const x = own[w.id];
      if (!isObj(x) || !Array.isArray(x.network)) return [];
      const db = x.level_db;
      return [[w.id, { network: x.network.slice(0, MAX_PARTS).map(partFrom).filter((p): p is Part => p !== null), level_db: typeof db === "number" && db >= LEVEL_DB_RANGE[0] && db <= LEVEL_DB_RANGE[1] ? db : 0, invert: x.invert === true }] as const];
    });
    if (!kept.length) return null;
    const crossover = isObj(v.crossover) ? Object.fromEntries(VARIANT_SETTINGS.filter((k) => (v.crossover as Raw)[k] !== undefined).map((k) => [k, (v.crossover as Raw)[k]])) : {};
    return { name: nameFrom(v.name, or), ways: Object.fromEntries(kept), crossover, ...(v.mixed === true ? { mixed: true as const } : {}) };
  };
  const before = one(raw.before, BEFORE);
  const saved = (Array.isArray(raw.saved) ? raw.saved : []).slice(0, MAX_VARIANTS).flatMap((v) => one(v, "Variant 1") ?? []);
  return saved.length || before ? { name, saved, ...(before ? { before } : {}) } : null;
}

/** A way's crossover side from a link or file (missing fields take their defaults). */
function wayXoFrom(w: Raw): WayXo | null {
  if (typeof w.id !== "string" || !/^[a-z0-9_-]{1,12}$/i.test(w.id) || !WAY_ROLES.includes(w.role as WayRole)) return null;
  const x = newWayXo(w.id, w.role as WayRole);
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  const fid = (v: unknown) => (typeof v === "string" && FILE_ID.test(v) ? v : null);
  x.inSpeaker = typeof w.inSpeaker === "string" && w.inSpeaker.length <= 12 ? w.inSpeaker : null;
  x.sharesBoxWith = typeof w.sharesBoxWith === "string" ? w.sharesBoxWith : null;
  x.chamberIn = typeof w.chamberIn === "string" && w.chamberIn.length <= 12 ? w.chamberIn : null;
  x.chamberShape = w.chamberShape === "shelf" || w.chamberShape === "box" || w.chamberShape === "main" ? w.chamberShape : null;
  if (Array.isArray(w.network)) x.network = w.network.slice(0, MAX_PARTS).map(partFrom).filter((p): p is Part => p !== null);
  x.level_db = num(w.level_db, ...LEVEL_DB_RANGE) ?? 0;
  x.invert = w.invert === true;
  x.x_cm = num(w.x_cm, -50, 500);
  x.y_cm = num(w.y_cm, -50, 500);
  x.spacing_cm = num(w.spacing_cm, 1, 200);
  x.offset_mm = num(w.offset_mm, -100, 300);
  if (isObj(w.source)) {
    const src = w.source;
    const kind = src.kind === "datasheet" || src.kind === "measured" ? src.kind : "sim";
    const on = src.measuredOn;
    const box = isObj(on) ? { w: num(on.box_w_cm, 5, 300), h: num(on.box_h_cm, 5, 300) } : null;
    x.source = {
      kind,
      splice_hz: num(src.splice_hz, 100, 20000),
      frd: fid(src.frd),
      zma: fid(src.zma),
      measuredOn: on === "iec" || on === "speaker" ? on : box?.w && box.h ? { box_w_cm: box.w, box_h_cm: box.h } : "half",
      // Links from before the three-way choice: "includes timing" on was the timed case.
      phase: src.phase === "file" || src.phase === "timed" || src.phase === "minimum" ? src.phase : src.includesTiming === true ? "timed" : "minimum",
    };
    // A file source with no FRD can't be used: back to simulated.
    if (kind !== "sim" && !x.source.frd) x.source.kind = "sim";
    const oa = offAxisFrom(src.offAxis, fid);
    if (oa) x.source.offAxis = oa;
    if (typeof src.db === "string" && DB_CURVES.test(src.db)) x.source.db = src.db;
  }
  return x;
}

/** Off-axis data from a link or file: known kind, valid file ids and angles (one per plane and angle), or null. */
function offAxisFrom(raw: unknown, fid: (v: unknown) => string | null): OffAxisSource | null {
  if (!isObj(raw) || (raw.kind !== "maker" && raw.kind !== "polar") || !Array.isArray(raw.files)) return null;
  const seen = new Set<string>();
  const files: OffAxisSource["files"] = [];
  for (const f of raw.files.slice(0, MAX_POLAR_FILES)) {
    if (!isObj(f) || (f.plane !== "hor" && f.plane !== "ver") || typeof f.deg !== "number" || !Number.isFinite(f.deg) || Math.abs(f.deg) > 180) continue;
    const id = fid(f.id);
    const deg = Math.round(f.deg);
    const key = `${f.plane} ${deg}`;
    if (!id || seen.has(key)) continue;
    seen.add(key);
    files.push({ id, plane: f.plane, deg });
  }
  if (!files.length) return null;
  return { kind: raw.kind, files, mirror: raw.mirror !== false, measuredOn: raw.measuredOn === "half" ? "half" : "speaker" };
}

/** A way's crossover side for a link: only what differs from a new way. */
export function compactWayXo(w: WayXo): Raw {
  const d = newWayXo(w.id, w.role) as unknown as Raw;
  const out: Raw = {};
  for (const [k, v] of Object.entries(w)) {
    if (k === "id" || k === "role" || JSON.stringify(v) !== JSON.stringify(d[k])) out[k] = v;
  }
  if (isObj(out.source)) {
    const src: Raw = {};
    for (const [k, v] of Object.entries(out.source)) if (JSON.stringify(v) !== JSON.stringify((DEFAULT_SOURCE as unknown as Raw)[k])) src[k] = v;
    out.source = src;
  }
  return out;
}

export interface SpeakerBlock {
  /** One per way, lowest first; ways[0] is the top level of the project. */
  ways: WayXo[];
  /** The box-simulator fields of ways 1…n−1 (way 0's are the project's top level). */
  others: WayState[];
  /** Filled by later steps (starting point, target level, measured system overlay). */
  crossover: Record<string, unknown>;
  /**
   * Response and impedance files the ways use, by id (a hash of the file's text). Links carry
   * them packed (curveCodec.ts); browser saves and project files also keep the original text.
   */
  files?: Record<string, SpeakerFile>;
  /** The listening point: distance on axis, and where the axis meets the baffle (null = the default). */
  listening: { distance_m: number; x_cm: number | null; y_cm: number | null };
  /**
   * The one cabinet (the lowest way's box, whose front is the baffle). `below_cm`: a sealed space
   * under the woofer's box, closed off by a divider (its inside height, cm); absent or 0 = the
   * woofer's box fills the cabinet. `solve`: the side the one-cabinet solver works out (sections.ts);
   * absent = a project from before it, joined to the one cabinet on its first edit (cabinet.ts joinCabinet).
   */
  cabinet?: { below_cm?: number; solve?: "depth" | "height" | "none" };
  /** Checks the user accepted (checks.ts): the issue's id and its value then. Absent = none. */
  accepted?: Accepted[];
  /** Other crossovers kept beside the one in use (variants.ts). Absent = none. */
  variants?: Variants;
  /** Only in a view: which way is on top (swapped with way 0). Never stored or linked. */
  viewWay?: number;
}

/** A crossover kept beside the one in use (variants.ts): each way's parts, level and polarity by the way's id, and the Crossover card's settings as they stood. */
export interface Variant {
  /** Its name, given by the app and unlike any other's: "Variant 2", "Before tune". */
  name: string;
  ways: Record<string, Pick<WayXo, "network" | "level_db" | "invert">>;
  crossover: Record<string, unknown>;
  /** A way it had parts for has been removed from the speaker since. */
  mixed?: true;
}
export interface Variants {
  /** The name of the crossover in use, which is the speaker's own. */
  name: string;
  saved: Variant[];
  /** The crossover from before the last tune or build. */
  before?: Variant;
}

/** An accepted check as saved in the project: the issue's id and its value then (0 when it has none). */
export interface Accepted {
  id: string;
  at: number;
}

/** Acceptances a project keeps (oldest dropped first). */
export const MAX_ACCEPTED = 100;

/** Acceptances from raw (decoded) data: valid entries only, one per id (the last), at most MAX_ACCEPTED. */
export function acceptedFrom(raw: unknown): Accepted[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, number>();
  for (const a of raw) {
    if (!a || typeof a !== "object") continue;
    const { id, at } = a as { id?: unknown; at?: unknown };
    if (typeof id !== "string" || id.length === 0 || id.length > 120) continue;
    out.delete(id);
    out.set(id, typeof at === "number" && Number.isFinite(at) ? at : 0);
  }
  return [...out].slice(-MAX_ACCEPTED).map(([id, at]) => ({ id, at }));
}

export interface SpeakerFile {
  /** The file's name as loaded ("SB26ADC.frd"). */
  name: string;
  kind: "frd" | "zma";
  /** curveCodec.ts packed form ("" until a database curve has been fetched). */
  packed: string;
  /**
   * A curve from the database's traced datasheet curves (#1085): "<driver id>#<hash>/<part>", part
   * "frd", "zma" or "off/<hor|ver>/<deg>". Links carry only this; the curve is fetched on open.
   */
  db?: string;
}

/** A database curve reference: "<brand>/<model>#<12 hex>/<frd | zma | off/hor|ver/deg>". */
export const DB_FILE = /^[a-z0-9-]+\/[a-z0-9.-]+#[0-9a-f]{12}\/(frd|zma|off\/(hor|ver)\/-?\d{1,3})$/;
/** The traced curves a way was given from the database: "<brand>/<model>#<12 hex>". */
export const DB_CURVES = /^[a-z0-9-]+\/[a-z0-9.-]+#[0-9a-f]{12}$/;

export const MAX_WAYS = 5;
/** Files a speaker may hold (two per way, plus a measured system and a spare or two). */
/** Files one speaker can hold: response and impedance files, plus polar sets (up to 72 per way). */
export const MAX_FILES = 200;
export const FILE_ID = /^[0-9a-f]{16}$/;
export const DEFAULT_LISTENING: SpeakerBlock["listening"] = { distance_m: 2, x_cm: null, y_cm: null };

export const wayCount = (s: AppState): number => s.speaker.ways.length;

const pickWay = (s: AppState): WayState => {
  const out: Record<string, unknown> = {};
  for (const k of WAY_KEYS) if (s[k] !== undefined) out[k] = s[k];
  return out as WayState;
};

/** The project with these way fields on top (optional ones absent when the way has none). */
function withWay(s: AppState, w: WayState): AppState {
  const out: Record<string, unknown> = { ...s };
  for (const k of WAY_KEYS) {
    if (w[k] === undefined) delete out[k];
    else out[k] = w[k];
  }
  return out as unknown as AppState;
}

/** Swap way 0 (on top) with way k (in others[k − 1]). Its own inverse. */
function swap(s: AppState, k: number): AppState {
  const sp = s.speaker!;
  const top = pickWay(s);
  const others = sp.others.slice();
  const theirs = others[k - 1]!;
  others[k - 1] = top;
  return withWay({ ...s, speaker: { ...sp, others } }, theirs);
}

/** The project as stored: way 0 on top, no viewWay. A view of way k is turned back; anything else is returned as it is. */
export function canonical(s: AppState): AppState {
  // `?.`: encodeState also writes raw states (a project file from before v2 has no block).
  const k = s.speaker?.viewWay;
  if (!k) return s;
  const back = swap(s, k);
  const { viewWay: _v, ...sp } = back.speaker!;
  return { ...back, speaker: sp };
}

// One view per project and way: a way switch then hands the screens the same object Checks and the
// other ways' runs already hold, so what's cached on it (port checks, cabinets) carries over.
const views = new WeakMap<AppState, Map<number, AppState>>();
/** What the screens see with way k selected: that way's fields on top, the shared ones as they are. */
export function viewOf(s: AppState, k: number): AppState {
  const c = canonical(s);
  if (!c.speaker || k <= 0 || k >= c.speaker.ways.length) return c;
  let per = views.get(s);
  if (!per) views.set(s, (per = new Map()));
  const hit = per.get(k);
  if (hit) return hit;
  const v = swap(c, k);
  const view = { ...v, speaker: { ...v.speaker!, viewWay: k } };
  per.set(k, view);
  return view;
}

/** Which ways differ between two projects (canonical indexes); shared-field changes count for none. */
export function changedWays(a: AppState, b: AppState): number[] {
  const ca = canonical(a);
  const cb = canonical(b);
  const n = Math.max(wayCount(ca), wayCount(cb));
  const out: number[] = [];
  // Which opening of the project it is, and the drivers' sizes arriving from the database, change nothing in a way (`savedOnly`'s fields).
  const plain = (key: string, v: unknown) => (key === "openedAs" || key === "driverFrame_mm" ? undefined : v);
  const same = (x: unknown, y: unknown) => x === y || JSON.stringify(x, plain) === JSON.stringify(y, plain);
  for (let i = 0; i < n; i++) {
    const wa = i === 0 ? pickWay(ca) : ca.speaker.others[i - 1];
    const wb = i === 0 ? pickWay(cb) : cb.speaker.others[i - 1];
    if (!same(wa, wb) || !same(ca.speaker.ways[i], cb.speaker.ways[i])) out.push(i);
  }
  return out;
}

const rank = (r: WayRole) => RANK[r];

/**
 * How many ways the speaker is, as its crossover is named (#1253 item 4, T-077): a woofer that
 * shares the rank of the way below it (a second woofer) counts a half: woofer, woofer, tweeter is
 * "2.5"; four such ways "3.5". Two woofers alone are two ways: there is nothing above them to
 * take a half from (#1659).
 */
export function wayCountLabel(s: AppState): string {
  const roles = canonical(s).speaker.ways.map((w) => w.role);
  let n = roles.length;
  for (let i = 1; i < roles.length; i++) if (rank(roles[i]!) === rank(roles[i - 1]!)) n -= 0.5;
  return String(n < 2 ? roles.length : n);
}

/** Roles low to high; only a woofer may share a rank with the way below it (2.5-way). */
export function rolesOk(roles: WayRole[]): boolean {
  for (let i = 1; i < roles.length; i++) {
    const a = rank(roles[i - 1]!);
    const b = rank(roles[i]!);
    if (b < a || (b === a && roles[i] !== "woofer")) return false;
  }
  return true;
}

function newWayId(ways: WayXo[]): string {
  let i = ways.length + 1;
  while (ways.some((w) => w.id === `w${i}`)) i++;
  return `w${i}`;
}

/** A way's fields for a new way: the given ones over the example driver's, with no overlays. */
export function newWay(fields: Partial<WayState> = {}): WayState {
  return { ...pickWay(DEFAULT_STATE), measured: [], compare: null, ...fields };
}

/**
 * A new lowest way's volume block: its driver's own fields on the cabinet the speaker already has
 * (#1795, and #1806 when the way below it is removed). A way brings the calculator box it was sized
 * in; taking that for a speaker of two or more ways resized the whole cabinet (40 cm wide to 8) and
 * reset its walls. One way keeps its own flow: the cabinet is sized for the new lowest way.
 */
function onCabinetOf(s: AppState, own: AppState["volume"]): AppState["volume"] {
  const v = s.volume;
  if (v.shape !== "box" || s.speaker.ways.length < 2) return own;
  const { shape, width_cm, height_cm, depth_cm, wall_mm, bracing_pct, sheetW_mm, sheetH_mm, kerf_mm } = v;
  return { ...own, shape, width_cm, height_cm, depth_cm, wall_mm, bracing_pct, sheetW_mm, sheetH_mm, kerf_mm };
}

/** The lowest way is built in a box of the cabinet: not a line, in a wall or an open baffle. */
function lowestBoxed(s: AppState): boolean {
  const d = speakerDesign(s, s.speaker.ways[0]!.inSpeaker);
  return !!d && d.kind !== "line" && d.kind !== "ib" && d.kind !== "ob";
}

/** The boards the cabinet is cut from (walls, bracing, sheet), on another volume block. */
function onBoardsOf(s: AppState, own: AppState["volume"]): AppState["volume"] {
  if (s.volume.shape !== "box") return own;
  const { wall_mm, bracing_pct, sheetW_mm, sheetH_mm, kerf_mm } = s.volume;
  return { ...own, wall_mm, bracing_pct, sheetW_mm, sheetH_mm, kerf_mm };
}

/**
 * Add a way with this role, at its place in the low-to-high order. Below the lowest way it becomes
 * way 0, the project's top level (the cabinet, baffle and MCP follow it); the old way 0 moves to the
 * other ways. Returns the project and the new way's index, or a reason it can't be added.
 */
export function addWay(s0: AppState, role: WayRole, fields: Partial<WayState> = {}): { state: AppState; index: number } | string {
  const s = canonical(s0);
  const sp: SpeakerBlock = s.speaker;
  if (sp.ways.length >= MAX_WAYS) return `A speaker can have up to ${MAX_WAYS} ways.`;
  let at = sp.ways.length;
  while (at > 0 && rank(sp.ways[at - 1]!.role) > rank(role)) at--;
  const ways = sp.ways.slice();
  ways.splice(at, 0, newWayXo(newWayId(sp.ways), role));
  if (!rolesOk(ways.map((w) => w.role))) return `There is already a ${ROLE_NAME[role].toLowerCase()}.`;
  const others = sp.others.slice();
  let top = s;
  if (at === 0) {
    // The new lowest way takes the top level; the old one joins the others.
    others.unshift(pickWay(s));
    const way = newWay(fields);
    // A lowest way with no box of its own never had that cabinet: it is sized for the new way, in the same boards (#1812).
    // One with all three sides typed stays as typed.
    top = withWay(s, { ...way, volume: sp.ways.length < 2 || lowestBoxed(s) || sp.cabinet?.solve === "none" ? onCabinetOf(s, way.volume) : onBoardsOf(s, way.volume) });
  } else {
    others.splice(at - 1, 0, newWay(fields));
  }
  // The second way turns the baffle's edge diffraction on (once: a speaker's ways meet around the
  // baffle step, so the first sum should include it). Projects that already have ways keep theirs.
  const base = sp.ways.length === 1 ? { ...top, baffle: { ...top.baffle, on: true } } : top;
  return { state: { ...base, speaker: { ...sp, ways, others } }, index: at };
}

/** Remove way i (not the last one left). Back to one way the block stays. Ways sharing its box stop sharing. */
export function removeWay(s0: AppState, i: number): AppState {
  const s = canonical(s0);
  const sp = s.speaker;
  if (!sp || i < 0 || i >= sp.ways.length) return s;
  const gone = sp.ways[i]!.id;
  let base = s;
  let others = sp.others.slice();
  if (i === 0) {
    // Way 1 moves to the top. With two or more ways left it stays in the cabinet there is, whose
    // depth is then worked out for the boxes left (#1806). One way left gets its own box in the same
    // boards (#1829; removeWayAt sizes it). A lowest way with no box of its own (a line, in a wall, an
    // open baffle) never had that cabinet: the next way's own is taken, as before.
    const up = others[0]!;
    base = withWay(s, lowestBoxed(s) ? { ...up, volume: sp.ways.length > 2 ? onCabinetOf(s, up.volume) : onBoardsOf(s, up.volume) } : up);
    others = others.slice(1);
  } else {
    others.splice(i - 1, 1);
  }
  const ways = sp.ways.filter((_, j) => j !== i).map((w) => (w.sharesBoxWith === gone ? { ...w, sharesBoxWith: null } : w)).map((w) => (w.chamberIn === gone ? { ...w, chamberIn: null } : w));
  // The filters that faced the removed way go (#1250, A): the way below loses its low-pass, the way
  // above its high-pass; a lone way keeps no crossover. Other parts (an L-pad, a Zobel, a baffle
  // step, a notch) stay. Typed points of the pairs it was in go; the ways that now meet get the suggested one.
  const below = i - 1;
  const above = i; // the way above, after the removal
  const n = ways.length;
  const cut = ways.map((w, j) => {
    const lone = n === 1;
    const lp = lone || j === below;
    const hp = lone || (j === above && i > 0) || (i === 0 && j === 0);
    if (!lp && !hp) return w;
    const network = w.network.filter((p) => !((hp && isHighPassPart(p)) || (lp && isLowPassPart(p))));
    return network.length === w.network.length ? w : { ...w, network };
  });
  const typed = Array.isArray(sp.crossover.points) ? (sp.crossover.points as unknown[]) : null;
  let crossover = sp.crossover;
  if (typed) {
    // points[k] sits between way k and way k + 1.
    const points = i === 0 ? typed.slice(1) : i >= sp.ways.length - 1 ? typed.slice(0, i - 1) : [...typed.slice(0, i - 1), null, ...typed.slice(i + 1)];
    crossover = { ...sp.crossover, points: points.slice(0, Math.max(0, n - 1)) };
  }
  const variants = variantsLessWay(sp.variants, gone);
  return { ...base, speaker: { ...sp, ways: cut, others, crossover, ...(variants ? { variants } : {}) } };
}

/** A filter's part on the high-pass side of a ladder: a capacitor in line, a coil across. */
export const isHighPassPart = (p: Part) => (p.kind === "C" && p.pos === "series") || (p.kind === "L" && p.pos === "shunt");
/** A filter's part on the low-pass side: a coil in line, a capacitor across. */
export const isLowPassPart = (p: Part) => (p.kind === "L" && p.pos === "series") || (p.kind === "C" && p.pos === "shunt");

/**
 * Chambers that can't be: a way built inside another must be a mid or mid-bass, not the lowest way
 * and not sharing a box; its host must exist, be another way and have a box of its own. Fixed in
 * place (the chamber is dropped: the way gets its own box again).
 */
export function fixChambers(ways: WayXo[]): void {
  const byId = new Map(ways.map((w) => [w.id, w]));
  for (const [i, w] of ways.entries()) {
    if (!w.chamberIn) continue;
    const host = byId.get(w.chamberIn);
    if (i === 0 || !CHAMBER_ROLES.includes(w.role) || w.sharesBoxWith || !host || host === w || host.chamberIn || host.sharesBoxWith) w.chamberIn = null;
  }
}

/** Why way i can't be built as a chamber in way h's box, or null when it can. */
export function chamberProblem(s0: AppState, i: number, h: number): string | null {
  const ways = canonical(s0).speaker.ways;
  const w = ways?.[i];
  const host = ways?.[h];
  if (!w || !host || i === h) return "Pick another way's box.";
  if (i === 0) return "The lowest way has a box of its own.";
  if (!CHAMBER_ROLES.includes(w.role)) return "Only a mid or mid-bass is built as a chamber.";
  if (w.sharesBoxWith) return "This way shares a box already.";
  if (host.chamberIn || host.sharesBoxWith) return `The ${wayName(s0, h).toLowerCase()} isn't a box of its own.`;
  return null;
}

/** Change way i's role, if the order still holds. */
export function setRole(s0: AppState, i: number, role: WayRole): AppState | string {
  const s = canonical(s0);
  if (!s.speaker || !s.speaker.ways[i]) return s;
  const ways = s.speaker.ways.map((w, j) => (j === i ? { ...w, role } : w));
  if (!rolesOk(ways.map((w) => w.role))) return "Ways go from the lowest to the highest.";
  fixChambers(ways);
  return { ...s, speaker: { ...s.speaker, ways } };
}

/** The speaker's files that something uses (a way's source or the measured system overlay); links keep only these. */
export function usedFiles(sp: SpeakerBlock): Record<string, SpeakerFile> {
  const ids = new Set<string>();
  for (const w of sp.ways) {
    if (w.source.frd) ids.add(w.source.frd);
    if (w.source.zma) ids.add(w.source.zma);
    for (const f of w.source.offAxis?.files ?? []) ids.add(f.id);
  }
  if (typeof sp.crossover.systemOverlay === "string") ids.add(sp.crossover.systemOverlay);
  return Object.fromEntries(Object.entries(sp.files ?? {}).filter(([id]) => ids.has(id)));
}

/**
 * Add a file to the speaker (packed for links); the same text gives the same id, so loading it
 * twice keeps one copy. The original text goes to the browser's file store (fileStore.ts).
 */
export function addSpeakerFile(s0: AppState, id: string, file: { name: string; kind: "frd" | "zma"; curve: Curve }): AppState | string {
  const s = canonical(s0);
  const files = { ...(s.speaker.files ?? {}) };
  if (!files[id] && Object.keys(files).length >= MAX_FILES) return `A speaker can hold up to ${MAX_FILES} files.`;
  files[id] = { name: file.name, kind: file.kind, packed: packCurve(file.curve, file.kind === "frd" ? "spl" : "impedance") };
  return { ...s, speaker: { ...s.speaker, files } };
}

/**
 * Change one box of way k, whichever way the screens show: through the stored project, not a view
 * an action captured before a way switch (#1380: a cross-way "Fit a port for this tuning").
 */
export function setWayDesign(s0: AppState, k: number, id: string, patch: Partial<DesignState>): AppState {
  const v = viewOf(s0, k);
  if (!v.designs.some((d) => d.id === id)) return canonical(s0);
  return canonical({ ...v, designs: v.designs.map((d) => (d.id === id ? ({ ...d, ...patch } as DesignState) : d)) });
}

/** Change way i's crossover side (which box is in the speaker, a shared box, its network, source, place…). */
export function setWayXo(s0: AppState, i: number, patch: Partial<Omit<WayXo, "id" | "role">>): AppState {
  const s = canonical(s0);
  if (!s.speaker.ways[i]) return s;
  if (patch.sharesBoxWith !== undefined && patch.sharesBoxWith !== null) {
    const host = s.speaker.ways.findIndex((w) => w.id === patch.sharesBoxWith);
    // Only a lower way's box, never one that itself shares, and not while another way shares this one's.
    const id = s.speaker.ways[i]!.id;
    if (host < 0 || host >= i || s.speaker.ways[host]!.sharesBoxWith || s.speaker.ways.some((w) => w.sharesBoxWith === id)) return s;
  }
  if (patch.chamberIn !== undefined && patch.chamberIn !== null) {
    const host = s.speaker.ways.findIndex((w) => w.id === patch.chamberIn);
    if (chamberProblem(s, i, host)) return s;
  }
  const ways = s.speaker.ways.map((w, j) => (j === i ? { ...w, ...patch } : w));
  // A way that now shares a box, or a host that became a chamber itself, drops what can't be.
  fixChambers(ways);
  return { ...s, speaker: { ...s.speaker, ways } };
}

/** The listening point: distance, and where its axis meets the baffle (null = the default). */
export function setListening(s0: AppState, patch: Partial<SpeakerBlock["listening"]>): AppState {
  const s = canonical(s0);
  if (!s.speaker) return s;
  return { ...s, speaker: { ...s.speaker, listening: { ...s.speaker.listening, ...patch } } };
}

/** The speaker's crossover settings (starting point and the like). */
export function setCrossover(s0: AppState, patch: Record<string, unknown>): AppState {
  const s = canonical(s0);
  if (!s.speaker) return s;
  return { ...s, speaker: { ...s.speaker, crossover: { ...s.speaker.crossover, ...patch } } };
}

/** Change several ways' crossover sides at once (one undo step): patches by way index. */
export function setWaysXo(s0: AppState, patches: readonly (Partial<Omit<WayXo, "id" | "role">> | null)[]): AppState {
  const s = canonical(s0);
  if (!s.speaker) return s;
  const ways = s.speaker.ways.map((w, i) => (patches[i] ? { ...w, ...patches[i] } : w));
  fixChambers(ways);
  return { ...s, speaker: { ...s.speaker, ways } };
}

/**
 * The box design a way's view puts in the speaker: its chosen one if it's still there (hidden too:
 * hiding a box only hides its curves, #1251), else the first that's on.
 */
export function speakerDesign(view: AppState, inSpeaker: string | null | undefined) {
  return view.designs.find((d) => d.id === inSpeaker) ?? view.designs.find((d) => d.on) ?? null;
}

/** Whether a way has a box of its own design: not just a driver on the front (an infinite-baffle "No box"). */
export function wayHasBox(view: AppState): boolean {
  return view.designs.some((d) => d.kind !== "ib");
}

/** Above this the box model of a dome is an ideal piston: no dome bumps, faceplate or breakup. */
export const PISTON_ABOVE_HZ = 3000;

/**
 * A way that's only the box model up top: a dome (tweeter, or any driver under 15 cm²) simulated with
 * no maker's FRD joined above the splice. Its crossover is designed on an ideal piston there.
 */
export function pistonOnly(s: AppState, k: number): boolean {
  const x = s.speaker.ways[k];
  if (!x || x.source.kind !== "sim" || x.source.frd) return false;
  const sd = allWays(s)[k]?.ts.sd_cm2;
  return x.role === "tweeter" || (sd !== undefined && sd > 0 && sd < 15);
}

/** A dome's Le above this is likely a datasheet typo or a wrong fit (domes are usually under 0.1 mH). */
export const DOME_LE_MAX_MH = 0.3;
export const unusualDomeLe = (v: Pick<AppState, "ts" | "le_mh">): boolean => !!v.ts.sd_cm2 && v.ts.sd_cm2 < 15 && v.le_mh > DOME_LE_MAX_MH;

/** A way's name: its role, numbered when the role repeats ("Woofer 2" in a 2.5-way). */
export function wayName(s: AppState, i: number): string {
  const ways = canonical(s).speaker.ways;
  if (!ways?.[i]) return ROLE_NAME.woofer;
  const role = ways[i]!.role;
  const same = ways.filter((w) => w.role === role);
  return same.length > 1 ? `${ROLE_NAME[role]} ${same.indexOf(ways[i]!) + 1}` : ROLE_NAME[role];
}

/** Each way's view in order (for System and the Speaker bar later). */
export const allWays = (s: AppState): AppState[] => Array.from({ length: wayCount(s) }, (_, i) => viewOf(s, i));

// ---------------------------------------------------------------------------------------------
// Links and files

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * The block from a link or file, checked; null drops it (the project opens as its way 0).
 * `decodeWay` turns one stored way into its fields with the same fixers as the top level.
 */
export function speakerFrom(raw: unknown, decodeWay: (w: Raw) => WayState | null): SpeakerBlock | null {
  if (!isObj(raw) || !Array.isArray(raw.ways)) return null;
  // A one-way block may leave its (empty) others out.
  const rawOthers: unknown[] = Array.isArray(raw.others) ? raw.others : raw.ways.length === 1 && raw.others === undefined ? [] : [null];
  const n = raw.ways.length;
  if (n < 1 || n > MAX_WAYS || rawOthers.length !== n - 1) return null;
  const ways: WayXo[] = [];
  for (const w of raw.ways) {
    const x = isObj(w) ? wayXoFrom(w) : null;
    if (!x) return null;
    ways.push(x);
  }
  const ids = new Set(ways.map((w) => w.id));
  if (ids.size !== n || !rolesOk(ways.map((w) => w.role))) return null;
  // A shared box is a lower way's own box: not a higher way's, and not one that is itself shared (that way gets its own box).
  const at = new Map(ways.map((w, i) => [w.id, i]));
  const sharesOf = ways.map((w) => w.sharesBoxWith);
  ways.forEach((w, i) => {
    const h = w.sharesBoxWith ? at.get(w.sharesBoxWith) : undefined;
    if (w.sharesBoxWith && (h === undefined || h >= i || sharesOf[h])) w.sharesBoxWith = null;
  });
  fixChambers(ways);
  const others: WayState[] = [];
  for (const o of rawOthers) {
    const w = isObj(o) ? decodeWay(o) : null;
    if (!w) return null;
    others.push(w);
  }
  const l = isObj(raw.listening) ? raw.listening : {};
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  const files: Record<string, SpeakerFile> = {};
  if (isObj(raw.files)) {
    for (const [id, f] of Object.entries(raw.files).slice(0, MAX_FILES)) {
      if (!FILE_ID.test(id) || !isObj(f) || typeof f.name !== "string" || (f.kind !== "frd" && f.kind !== "zma")) continue;
      // A database curve: links carry the reference only; the app fetches the curve (dbCurves.ts).
      if (typeof f.db === "string" && DB_FILE.test(f.db)) {
        const packed = typeof f.packed === "string" ? f.packed : "";
        files[id] = { name: f.name.slice(0, 80), kind: f.kind, packed, db: f.db };
        continue;
      }
      if (typeof f.packed !== "string") continue;
      try {
        if (unpackCurve(f.packed).kind !== (f.kind === "frd" ? "spl" : "impedance")) continue;
      } catch {
        continue;
      }
      files[id] = { name: f.name.slice(0, 80), kind: f.kind, packed: f.packed };
    }
  }
  return {
    ways,
    others,
    crossover: isObj(raw.crossover) ? raw.crossover : {},
    ...(Object.keys(files).length ? { files } : {}),
    listening: { distance_m: num(l.distance_m, 0.1, 20) ?? DEFAULT_LISTENING.distance_m, x_cm: num(l.x_cm, -500, 500), y_cm: num(l.y_cm, -500, 500) },
    ...((): Partial<SpeakerBlock> => {
      const below = isObj(raw.cabinet) ? num(raw.cabinet.below_cm, 0, 500) : null;
      const solve = isObj(raw.cabinet) && (raw.cabinet.solve === "depth" || raw.cabinet.solve === "height" || raw.cabinet.solve === "none") ? raw.cabinet.solve : null;
      return below || solve ? { cabinet: { ...(below ? { below_cm: below } : {}), ...(solve ? { solve } : {}) } } : {};
    })(),
    ...((): Partial<SpeakerBlock> => {
      const accepted = acceptedFrom(raw.accepted);
      return accepted.length ? { accepted } : {};
    })(),
    ...((): Partial<SpeakerBlock> => {
      const variants = variantsFrom(raw.variants, ways);
      return variants ? { variants } : {};
    })(),
  };
}

/** The sealed space under the woofer's box (inside height, cm); 0 = none. */
export const belowCm = (s: AppState): number => canonical(s).speaker.cabinet?.below_cm ?? 0;

/**
 * The view's box as its driver sees it: for the lowest way of a cabinet with a sealed space below,
 * the box above the divider (the divider is its bottom wall). Anything else: the box as it is.
 */
export function boxVolumeOf(view: AppState): AppState["volume"] {
  const v = view.volume;
  const below = view.speaker && !view.speaker.viewWay ? (view.speaker.cabinet?.below_cm ?? 0) : 0;
  if (!(below > 0) || v.shape !== "box") return v;
  return { ...v, height_cm: Math.max((2 * v.wall_mm) / 10 + 1, v.height_cm - below - v.wall_mm / 10) };
}

/** Set the sealed space under the woofer's box (0 = none). */
export function setBelow(s0: AppState, below_cm: number): AppState {
  const s = canonical(s0);
  if (!s.speaker) return s;
  const b = Math.round(Math.max(0, below_cm) * 10) / 10;
  return withCabinet(s, { below_cm: b > 0 ? b : undefined });
}

/** Which side of the one cabinet is worked out (sections.ts): depth (the default), height or none. */
export function setSolve(s0: AppState, solve: "depth" | "height" | "none"): AppState {
  return withCabinet(canonical(s0), { solve });
}

function withCabinet(s: AppState, patch: NonNullable<SpeakerBlock["cabinet"]>): AppState {
  if (!s.speaker) return s;
  const { cabinet, ...rest } = s.speaker;
  const next = { ...cabinet, ...patch };
  const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as NonNullable<SpeakerBlock["cabinet"]>;
  return { ...s, speaker: Object.keys(clean).length ? { ...rest, cabinet: clean } : rest };
}

/**
 * The parts of the single-driver passive network (the old one-way Passive card: four branches, in line /
 * across / in line / across) as crossover parts. A coil's resistance in the same branch is its DCR.
 */
export function partsFromPassive(branches: readonly PassiveBranch[]): Part[] {
  const out: Part[] = [];
  branches.slice(0, 4).forEach((b, k) => {
    const r = b.r ?? 0, l = b.l_mH ?? 0, c = b.c_uF ?? 0;
    if (!(r > 0 || l > 0 || c > 0)) return;
    const pos: Part["pos"] = k % 2 === 0 ? "series" : "shunt";
    if (b.join === "parallel" && [r, l, c].filter((v) => v > 0).length > 1) {
      if (l > 0) out.push({ pos, kind: "RLCp", R: r, L: l, rL: 0, C: c });
      else out.push({ pos, kind: "RCp", R: r, C: c });
      return;
    }
    if (l > 0 && c > 0) out.push({ pos, kind: "RLC", R: r, L: l, rL: 0, C: c });
    else if (l > 0) out.push({ pos, kind: "L", L: l, rL: r });
    else if (c > 0) out.push(r > 0 ? { pos, kind: "RC", R: r, C: c } : { pos, kind: "C", C: c });
    else out.push({ pos, kind: "R", R: r });
  });
  return out;
}

/**
 * Bring an older multi-way project up to date: a way's own passive parts (its System, which the
 * speaker's sum never used) move to the driver end of its crossover network, and the baffle is the
 * cabinet's front again (Layout could set a size of its own).
 */
export function migrateSpeaker(s0: AppState): AppState {
  const s = canonical(s0);
  const { depth_cm: _d, ...flat } = s.baffle;
  // The cabinet's front is the baffle (a typed size only stays for other shapes).
  const baffle = s.volume.shape === "box" && (!s.baffle.fromBox || s.baffle.depth_cm !== undefined) ? { ...flat, fromBox: true } : s.baffle;
  return { ...s, baffle };
}

/**
 * A network as the four passive branches Hornresp's Filter Wizard and the SPICE netlist take (in
 * line, across, in line, across), or null when it doesn't fit them (more parts, a coil's DCR in a
 * trap or notch, two parts in one slot). No parts: null.
 */
export function passiveOfNetwork(parts: readonly Part[]): { on: true; branches: PassiveBranch[] } | null {
  const on = parts.filter((p) => !p.off);
  if (!on.length) return null;
  const branches: PassiveBranch[] = [{}, {}, {}, {}];
  let slot = 0;
  for (const p of on) {
    const want = p.pos === "series" ? 0 : 1;
    while (slot < 4 && slot % 2 !== want) slot++;
    if (slot > 3) return null;
    const R = p.R ?? 0, L = p.L ?? 0, C = p.C ?? 0, rL = p.rL ?? 0;
    let b: PassiveBranch;
    switch (p.kind) {
      case "R":
        b = { r: R };
        break;
      case "L":
        b = { l_mH: L, ...(rL > 0 ? { r: rL } : {}) };
        break;
      case "C":
        b = { c_uF: C };
        break;
      case "RC":
        b = { r: R, c_uF: C };
        break;
      case "RCp":
        b = { r: R, c_uF: C, join: "parallel" };
        break;
      case "RLC":
      case "RLCp":
        if (rL > 0) return null;
        b = { ...(R > 0 ? { r: R } : {}), l_mH: L, c_uF: C, ...(p.kind === "RLCp" ? { join: "parallel" as const } : {}) };
        break;
      default:
        return null;
    }
    branches[slot] = b;
    slot++;
  }
  return { on: true, branches };
}

/** Pick a decoded project's way fields. */
export const wayFieldsOf = pickWay;
/** The project with these way fields on top. */
export const withWayFields = withWay;
