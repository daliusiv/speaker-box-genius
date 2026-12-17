/**
 * Data formats for the Speaker Box Genius database.
 *
 * Deliberately dependency-free so it runs in CI, in the browser and with
 * plain `node --experimental-strip-types`.
 *
 * Units are encoded in field names (e.g. `vas_l`, `sd_cm2`) so JSON files
 * are self-describing for contributors.
 */

export const DRIVER_TYPES = [
  "woofer",
  "subwoofer",
  "midbass",
  "midrange",
  "full-range",
  "car-audio",
  "tweeter",
  "other",
] as const;
export type DriverType = (typeof DRIVER_TYPES)[number];

export const SOURCE_KINDS = ["datasheet", "measured", "community"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const STATUSES = ["community", "verified"] as const;
export type Status = (typeof STATUSES)[number];

export interface Source {
  kind: SourceKind;
  url?: string;
  retrieved?: string; // YYYY-MM-DD
  by?: string; // e.g. "github:alice"
  method?: string; // e.g. "DATS v3, added mass"
  file?: string; // repo-relative path to a .zma
  note?: string;
}

/** What the radiating part is, for its estimated acoustic offset (a dome sits near the baffle, a cone's centre is behind it). */
export const DRIVER_FORMS = ["cone", "dome", "ring-radiator", "ribbon", "amt", "compression"] as const;
export type DriverForm = (typeof DRIVER_FORMS)[number];

/** What a maker's frequency-response file was measured on. */
export const MEASURED_ON = ["half-space", "iec-baffle", "test-box"] as const;
export type MeasuredOnKind = (typeof MEASURED_ON)[number];

/**
 * A link to the maker's response (.frd) or impedance (.zma) file for this driver, or a .zip
 * holding both. Links only: files are bundled only with the maker's permission.
 */
export interface ResponseFile {
  kind: "frd" | "zma" | "zip";
  url: string;
  /**
   * FRD or zip: what the response was measured on, when the maker says. An IEC baffle counts as
   * half space above ~200 Hz; a test box's own diffraction is divided out. Unknown: the app asks.
   */
  measured_on?: MeasuredOnKind;
  /** Test box only: its front (cm), and where the driver sat on it (cm from left, from top; centred when left out). */
  box_w_cm?: number;
  box_h_cm?: number;
  x_cm?: number;
  y_cm?: number;
  note?: string;
}

export const CONE_MATERIALS = ["paper", "polypropylene", "aluminium", "magnesium", "ceramic", "aramid", "carbon", "glass-fibre", "composite", "titanium", "beryllium", "silk", "other"] as const;
export const SURROUND_MATERIALS = ["rubber", "foam", "cloth", "paper", "other"] as const;
export const FRAME_MATERIALS = ["cast", "stamped", "plastic", "other"] as const;

/** What the cone (or dome), surround and frame are made of, as the datasheet says. */
export interface Materials {
  cone?: (typeof CONE_MATERIALS)[number];
  surround?: (typeof SURROUND_MATERIALS)[number];
  frame?: (typeof FRAME_MATERIALS)[number];
}

/**
 * The driver's size and mounting, from the datasheet's mechanical drawing (all optional).
 * A round frame has `frame_od_mm`, a square or rectangular one `frame_w_mm` and `frame_h_mm`;
 * a round hole `cutout_mm`, a rectangular one `cutout_w_mm` and `cutout_h_mm`.
 */
export interface Physical {
  displacement_l?: number;
  /** Front-mount baffle cutout. */
  cutout_mm?: number;
  /** Rear-mount cutout, when the datasheet gives one. */
  cutout_rear_mm?: number;
  cutout_w_mm?: number;
  cutout_h_mm?: number;
  /** Mounting depth: from the back of the flange (the baffle's front face) to the rearmost point. */
  depth_mm?: number;
  /** Overall depth: from the front-most point (surround, dome, phase plug) to the rearmost point. */
  depth_overall_mm?: number;
  frame_od_mm?: number;
  frame_w_mm?: number;
  frame_h_mm?: number;
  /** Flange thickness: the depth of a flush-mount recess. */
  flange_mm?: number;
  /** Motor (magnet or pot) outside diameter and height. */
  magnet_od_mm?: number;
  magnet_h_mm?: number;
  bolt_circle_mm?: number;
  bolt_holes?: number;
  bolt_hole_mm?: number;
  /** Dome or diaphragm diameter (domes, ring radiators, compression drivers). */
  dome_mm?: number;
  /** Voice-coil diameter. */
  vc_mm?: number;
  /** Net weight. */
  weight_kg?: number;
  /** Vented pole piece or back plate: needs more room behind the motor. */
  vented_pole?: boolean;
  materials?: Materials;
}

export interface DriverTS {
  fs: number; // Hz
  qms: number;
  qes: number;
  qts?: number;
  vas_l: number; // litres
  re: number; // ohms
  le_mh?: number;
  /** Optional L2R2 voice-coil model: Le + (L2 ∥ R2). Both or neither. */
  l2_mh?: number;
  r2_ohm?: number;
  bl?: number; // T·m
  mms_g?: number;
  sd_cm2: number;
  xmax_mm?: number; // one-way linear excursion
  pe_w?: number; // thermal power handling, RMS
  /** Tweeters only, when the datasheet gives it instead of Vas. */
  cms_mm_per_n?: number;
}

/**
 * Tweeters may leave out Qms, Qes and Vas when the datasheet gives what they follow from
 * (Mms or Cms, Bl, Qts): the loader works them out and lists them here. Never in a file.
 */
export type DerivedTs = ("qms" | "qes" | "vas_l")[];

/** Chart references a datasheet's response is drawn at. */
export const TRACE_REFS = ["2.83V/1m", "1W/1m"] as const;
export type TraceRef = (typeof TRACE_REFS)[number];

/**
 * Curves traced from the maker's published datasheet charts (#1085): our own derived data, read off
 * the chart like the dimensions, so no file of the maker's is copied. Each curve is packed with the
 * engine's curve codec, level only ("g…" a response, "y…" an impedance); the app works out minimum
 * phase. Written by `pnpm db:traces` from the recipes in packages/db-tools/traces/, never by hand.
 */
export interface TracedCurves {
  /** The datasheet the charts were read from. */
  url: string;
  /** Its page (1 = first). */
  page: number;
  /** YYYY-MM-DD the datasheet was read. */
  retrieved: string;
  /** On-axis response, packed ("g…"). */
  frd?: string;
  /** Impedance, packed ("y…"). */
  zma?: string;
  /** Off-axis responses from the same datasheet, packed ("g…"); degrees, + = right (hor) or up (ver). */
  off?: { deg: number; plane: "hor" | "ver"; frd: string }[];
  /** What the response was measured on, when the datasheet says. */
  measured_on?: MeasuredOnKind;
  /** The level reference of the response chart, when the datasheet says. */
  ref?: TraceRef;
  /** The sensitivity the datasheet states at that reference (dB), which the traced response is checked against. */
  sensitivity_db?: number;
  /**
   * Curves this entry had before a retrace, kept so a saved design or share link made with them
   * still opens with the same curves. Moved here by `pnpm db:traces`; `hash` is theirs.
   */
  previous?: { hash: string; frd?: string; zma?: string; off?: { deg: number; plane: "hor" | "ver"; frd: string }[] }[];
}

export interface Driver {
  brand: string;
  model: string;
  type: DriverType;
  nominal_ohms: number;
  size_in?: number;
  ts: DriverTS;
  physical?: Physical;
  sources: Source[];
  status: Status;
  notes?: string;
  /** 2 for dual voice coil drivers. Omit for single-coil drivers. */
  voice_coils?: 1 | 2;
  /**
   * DVC only: how the coils were wired when `ts` and `nominal_ohms` were
   * measured (manufacturers differ — Dayton Ultimax/Max-X use series).
   */
  ts_wiring?: "series" | "parallel";
  /**
   * Set when published parameters genuinely disagree with each other by more
   * than 15 % (it happens). Explains why, and downgrades the CI error to a warning.
   * Maintainers should check these entries when reviewing.
   */
  inconsistency_reason?: string;
  /**
   * Set after checking a value the plausibility checks flagged (an unusually large or
   * small Xmax for the cone, or a size that doesn't match Sd) and finding it correct.
   * Says what was checked; clears the flag.
   */
  plausibility_note?: string;
  /** What the radiating part is (cone when left out). */
  form?: DriverForm;
  /** The dome or diaphragm sits in a waveguide or horn (its acoustic centre is further back). */
  waveguide?: boolean;
  /** Links to the maker's FRD/ZMA downloads. */
  files?: ResponseFile[];
  /** Response, impedance and off-axis curves traced from the datasheet's charts. */
  traced?: TracedCurves;
  /** Set by the loader, not in files: tweeter T/S values worked out from the others. */
  ts_derived?: DerivedTs;
  /**
   * Set by the loader, not in files: a tweeter whose T/S values can't be completed (no Mms, Cms or
   * Vas published) but that links the maker's response file. It can't be simulated, so its
   * `ts.qms`, `ts.qes` and `ts.vas_l` may be missing; a multi-way design uses its files instead.
   */
  files_only?: true;
}

export interface PassiveRadiatorParams {
  fs?: number; // Hz, no added mass
  qms?: number;
  vas_l?: number;
  mms_g: number; // no added mass
  cms_mm_per_n?: number;
  sd_cm2: number;
  /** One-way linear excursion, as published. */
  xmax_mm?: number;
  /**
   * One-way mechanical limit (where it bottoms out), when that's the only travel figure
   * published (SB Acoustics, Purifi). Give xmax_mm, xmech_mm or both.
   */
  xmech_mm?: number;
  max_added_mass_g?: number;
}

/** The travel the simulation checks a passive radiator against: Xmax, or Xmech when no Xmax is published. */
export function prTravel(p: Pick<PassiveRadiatorParams, "xmax_mm" | "xmech_mm">): { mm: number; mechanical: boolean } {
  return p.xmax_mm !== undefined ? { mm: p.xmax_mm, mechanical: false } : { mm: p.xmech_mm!, mechanical: true };
}

export interface PassiveRadiator {
  brand: string;
  model: string;
  type: "passive-radiator";
  size_in?: number;
  params: PassiveRadiatorParams;
  physical?: Physical;
  sources: Source[];
  status: Status;
  notes?: string;
  /** As for drivers: a checked, correct value the plausibility checks would flag. */
  plausibility_note?: string;
}

export interface Brand {
  name: string;
  website?: string;
  country?: string;
  /**
   * Terms that replace the database's CC BY-NC-SA 4.0 licence for this brand's
   * entries, when the manufacturer allowed use in Speaker Box Genius but not
   * under Creative Commons (listed in LICENSE-DATA). Absent = CC BY-NC-SA 4.0.
   */
  licence?: string;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Plausible ranges; values outside are almost always typos or unit mix-ups. */
const RANGES: Record<string, [number, number]> = {
  fs: [5, 5000],
  qms: [0.3, 100],
  qes: [0.05, 20],
  qts: [0.05, 5],
  vas_l: [0.001, 10000],
  re: [0.1, 64],
  le_mh: [0, 20],
  l2_mh: [0.001, 50],
  r2_ohm: [0.01, 1000],
  bl: [0.1, 100],
  mms_g: [0.05, 2000],
  sd_cm2: [1, 10000],
  xmax_mm: [0.05, 100],
  xmech_mm: [0.05, 100],
  pe_w: [0.1, 20000],
  nominal_ohms: [0.5, 64],
  size_in: [0.5, 30],
  displacement_l: [0.0001, 100],
  cutout_mm: [10, 1000],
  cutout_rear_mm: [10, 1000],
  cutout_w_mm: [10, 1000],
  cutout_h_mm: [10, 1000],
  depth_mm: [5, 600],
  depth_overall_mm: [5, 650],
  frame_od_mm: [15, 1100],
  frame_w_mm: [15, 1100],
  frame_h_mm: [15, 1100],
  flange_mm: [0.5, 40],
  magnet_od_mm: [5, 500],
  magnet_h_mm: [2, 300],
  bolt_circle_mm: [15, 1100],
  bolt_holes: [1, 16],
  bolt_hole_mm: [1, 20],
  dome_mm: [5, 150],
  vc_mm: [5, 200],
  weight_kg: [0.005, 100],
  cms_mm_per_n: [0.001, 50],
  box_w_cm: [5, 300],
  box_h_cm: [5, 300],
  x_cm: [0, 300],
  y_cm: [0, 300],
  max_added_mass_g: [0, 5000],
};

type Errors = string[];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkKeys(obj: Record<string, unknown>, allowed: readonly string[], path: string, errors: Errors) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) errors.push(`${path}: unknown field "${k}"`);
  }
}

function num(obj: Record<string, unknown>, key: string, path: string, errors: Errors, required: boolean) {
  const v = obj[key];
  if (v === undefined) {
    if (required) errors.push(`${path}.${key}: required`);
    return;
  }
  if (typeof v !== "number" || !Number.isFinite(v)) {
    errors.push(`${path}.${key}: must be a number (got ${JSON.stringify(v)})`);
    return;
  }
  const range = RANGES[key];
  if (range && (v < range[0] || v > range[1])) {
    let hint = "check units";
    if (key.endsWith("_mm") && v * 25.4 >= range[0] && v * 25.4 <= range[1]) {
      hint = `if that's inches, ${v} in is ${(v * 25.4).toFixed(1)} mm`;
    } else if (key.endsWith("_l") && v * 28.3168 >= range[0] && v < range[0]) {
      hint = `if that's cubic feet, it's ${(v * 28.3168).toFixed(1)} L`;
    }
    errors.push(`${path}.${key}: ${v} is outside the plausible range ${range[0]}–${range[1]} (${hint})`);
  }
}

/** Longest brand and model name, and longest free-text note, a database entry may carry (#1260 B14). */
export const NAME_MAX = 80;
export const NOTE_MAX = 500;
// Tabs, line breaks and other control characters: none in any text field (an entry is one-line data).
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function str(obj: Record<string, unknown>, key: string, path: string, errors: Errors, required: boolean, max?: number) {
  const v = obj[key];
  if (v === undefined) {
    if (required) errors.push(`${path}.${key}: required`);
    return;
  }
  if (typeof v !== "string" || v.trim() === "") return void errors.push(`${path}.${key}: must be a non-empty string`);
  if (CONTROL.test(v)) errors.push(`${path}.${key}: must not contain line breaks, tabs or other control characters`);
  if (max !== undefined && v.length > max) errors.push(`${path}.${key}: at most ${max} characters (has ${v.length})`);
}

function oneOf(obj: Record<string, unknown>, key: string, allowed: readonly string[], path: string, errors: Errors) {
  const v = obj[key];
  if (typeof v !== "string" || !allowed.includes(v)) {
    errors.push(`${path}.${key}: must be one of ${allowed.join(", ")} (got ${JSON.stringify(v)})`);
  }
}

function validatePhysical(v: unknown, errors: Errors) {
  if (v === undefined) return;
  if (!isObj(v)) return void errors.push("physical: must be an object");
  checkKeys(v, [...PHYSICAL_NUMBERS, "vented_pole", "materials"], "physical", errors);
  for (const k of PHYSICAL_NUMBERS) num(v, k, "physical", errors, false);
  if (v.bolt_holes !== undefined && !Number.isInteger(v.bolt_holes)) errors.push("physical.bolt_holes: must be a whole number");
  if (v.vented_pole !== undefined && typeof v.vented_pole !== "boolean") errors.push("physical.vented_pole: must be true or false");
  validateMaterials(v.materials, errors);
  // The cross-checks below only run on numbers that passed (a bad value is already reported).
  const n = (k: string) => (typeof v[k] === "number" && Number.isFinite(v[k]) ? (v[k] as number) : undefined);
  const pair = (a: string, b: string) => {
    if ((n(a) === undefined) !== (n(b) === undefined)) errors.push(`physical: ${a} and ${b} go together`);
  };
  pair("cutout_w_mm", "cutout_h_mm");
  pair("frame_w_mm", "frame_h_mm");
  if (n("frame_od_mm") !== undefined && n("frame_w_mm") !== undefined) {
    errors.push("physical: give frame_od_mm (round frame) or frame_w_mm and frame_h_mm (square or rectangular), not both");
  }
  const less = (a: string, b: string, what: string, orEqual = false) => {
    const x = n(a), y = n(b);
    if (x !== undefined && y !== undefined && (orEqual ? x > y : x >= y)) errors.push(`physical.${a}: ${x} mm ${what} ${b} (${y} mm)`);
  };
  // The frame's largest size: its diameter, or a rectangular frame's diagonal (bolts sit in the corners).
  const fw = n("frame_w_mm"), fh = n("frame_h_mm");
  const frame = n("frame_od_mm") ?? (fw !== undefined && fh !== undefined ? Math.hypot(fw, fh) : undefined);
  const lessFrame = (a: string, what: string, orEqual = false) => {
    const x = n(a);
    if (x !== undefined && frame !== undefined && (orEqual ? x > frame : x >= frame)) {
      errors.push(`physical.${a}: ${x} mm ${what} the frame (${Math.round(frame)} mm across)`);
    }
  };
  lessFrame("cutout_mm", "must be smaller than");
  lessFrame("cutout_rear_mm", "must be smaller than");
  lessFrame("bolt_circle_mm", "must be smaller than");
  lessFrame("magnet_od_mm", "can't be larger than", true);
  lessFrame("dome_mm", "must be smaller than");
  less("cutout_w_mm", "frame_w_mm", "must be smaller than");
  less("cutout_h_mm", "frame_h_mm", "must be smaller than");
  less("cutout_mm", "bolt_circle_mm", "must be smaller than the bolt circle,");
  less("magnet_h_mm", "depth_mm", "must be smaller than the mounting depth,");
  less("magnet_h_mm", "depth_overall_mm", "must be smaller than the overall depth,");
  less("depth_mm", "depth_overall_mm", "can't be larger than the overall depth,", true);
  less("flange_mm", "depth_overall_mm", "must be smaller than the overall depth,");
  less("vc_mm", "cutout_mm", "must be smaller than the cutout,");
}

/** The number fields of `physical`, in mm unless the name says otherwise. */
export const PHYSICAL_NUMBERS = [
  "displacement_l", "cutout_mm", "cutout_rear_mm", "cutout_w_mm", "cutout_h_mm", "depth_mm", "depth_overall_mm",
  "frame_od_mm", "frame_w_mm", "frame_h_mm", "flange_mm", "magnet_od_mm", "magnet_h_mm",
  "bolt_circle_mm", "bolt_holes", "bolt_hole_mm", "dome_mm", "vc_mm", "weight_kg",
] as const;

function validateMaterials(v: unknown, errors: Errors) {
  if (v === undefined) return;
  if (!isObj(v)) return void errors.push("physical.materials: must be an object");
  checkKeys(v, ["cone", "surround", "frame"], "physical.materials", errors);
  if (v.cone !== undefined) oneOf(v, "cone", CONE_MATERIALS, "physical.materials", errors);
  if (v.surround !== undefined) oneOf(v, "surround", SURROUND_MATERIALS, "physical.materials", errors);
  if (v.frame !== undefined) oneOf(v, "frame", FRAME_MATERIALS, "physical.materials", errors);
}

function validateSources(v: unknown, errors: Errors) {
  if (!Array.isArray(v) || v.length === 0) {
    errors.push("sources: at least one source is required (datasheet link or your own measurement)");
    return;
  }
  v.forEach((s, i) => {
    const p = `sources[${i}]`;
    if (!isObj(s)) return void errors.push(`${p}: must be an object`);
    checkKeys(s, ["kind", "url", "retrieved", "by", "method", "file", "note"], p, errors);
    oneOf(s, "kind", SOURCE_KINDS, p, errors);
    for (const k of ["url", "retrieved", "by", "method", "file", "note"]) str(s, k, p, errors, false, k === "note" || k === "method" ? NOTE_MAX : undefined);
    if (typeof s.url === "string" && !/^https?:\/\//.test(s.url)) errors.push(`${p}.url: must start with http:// or https://`);
    if (typeof s.retrieved === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(s.retrieved)) {
      errors.push(`${p}.retrieved: use YYYY-MM-DD`);
    }
    if (s.kind === "datasheet" && s.url === undefined) errors.push(`${p}: a datasheet source needs a url`);
    if (s.kind === "measured" && s.method === undefined) errors.push(`${p}: a measured source needs a method`);
  });
}

function validateFiles(v: unknown, errors: Errors) {
  if (v === undefined) return;
  if (!Array.isArray(v)) return void errors.push("files: must be a list");
  v.forEach((f, i) => {
    const p = `files[${i}]`;
    if (!isObj(f)) return void errors.push(`${p}: must be an object`);
    checkKeys(f, ["kind", "url", "measured_on", "box_w_cm", "box_h_cm", "x_cm", "y_cm", "note"], p, errors);
    oneOf(f, "kind", ["frd", "zma", "zip"], p, errors);
    str(f, "url", p, errors, true);
    str(f, "note", p, errors, false, NOTE_MAX);
    if (typeof f.url === "string" && !/^https?:\/\//.test(f.url)) errors.push(`${p}.url: must start with http:// or https://`);
    if (f.measured_on !== undefined) {
      if (f.kind === "zma") errors.push(`${p}.measured_on: only for frd and zip files`);
      else oneOf(f, "measured_on", MEASURED_ON, p, errors);
    }
    for (const k of ["box_w_cm", "box_h_cm", "x_cm", "y_cm"]) num(f, k, p, errors, false);
    const box = f.box_w_cm !== undefined || f.box_h_cm !== undefined || f.x_cm !== undefined || f.y_cm !== undefined;
    if (f.measured_on === "test-box") {
      if (f.box_w_cm === undefined || f.box_h_cm === undefined) errors.push(`${p}: a test-box measurement needs box_w_cm and box_h_cm`);
    } else if (box) errors.push(`${p}: box_w_cm, box_h_cm, x_cm and y_cm are only for "measured_on": "test-box"`);
  });
}

const PACKED = /^([gy])(-?\d{1,4})\.(\d{1,4})\.([A-Za-z0-9_-]+)$/;

function validateTraced(v: unknown, errors: Errors) {
  if (v === undefined) return;
  if (!isObj(v)) return void errors.push("traced: must be an object");
  const p = "traced";
  checkKeys(v, ["url", "page", "retrieved", "frd", "zma", "off", "measured_on", "ref", "sensitivity_db", "previous"], p, errors);
  num(v, "sensitivity_db", p, errors, false);
  str(v, "url", p, errors, true);
  if (typeof v.url === "string" && !/^https?:\/\//.test(v.url)) errors.push(`${p}.url: must start with http:// or https://`);
  if (!Number.isInteger(v.page) || (v.page as number) < 1) errors.push(`${p}.page: must be a whole number from 1`);
  if (typeof v.retrieved !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.retrieved)) errors.push(`${p}.retrieved: must be a date, YYYY-MM-DD`);
  const packed = (x: unknown, tag: "g" | "y", at: string) => {
    const m = typeof x === "string" ? PACKED.exec(x) : null;
    if (!m || m[1] !== tag) errors.push(`${at}: must be a packed ${tag === "g" ? "response" : "impedance"} curve ("${tag}…"), written by pnpm db:traces`);
  };
  const curves = (c: Record<string, unknown>, at: string) => {
    if (c.frd !== undefined) packed(c.frd, "g", `${at}.frd`);
    if (c.zma !== undefined) packed(c.zma, "y", `${at}.zma`);
    if (c.off !== undefined) {
      if (!Array.isArray(c.off)) errors.push(`${at}.off: must be a list`);
      else
        c.off.forEach((o, i) => {
          const q = `${at}.off[${i}]`;
          if (!isObj(o)) return void errors.push(`${q}: must be an object`);
          checkKeys(o, ["deg", "plane", "frd"], q, errors);
          if (typeof o.deg !== "number" || o.deg === 0 || Math.abs(o.deg) > 180) errors.push(`${q}.deg: must be an angle from -180 to 180, not 0`);
          oneOf(o, "plane", ["hor", "ver"], q, errors);
          packed(o.frd, "g", `${q}.frd`);
        });
      if (c.frd === undefined) errors.push(`${at}.off: needs the on-axis frd too`);
    }
    if (c.frd === undefined && c.zma === undefined) errors.push(`${at}: needs frd, zma or both`);
  };
  curves(v, p);
  if (v.previous !== undefined) {
    if (!Array.isArray(v.previous)) errors.push(`${p}.previous: must be a list`);
    else
      v.previous.forEach((o, i) => {
        const q = `${p}.previous[${i}]`;
        if (!isObj(o)) return void errors.push(`${q}: must be an object`);
        checkKeys(o, ["hash", "frd", "zma", "off"], q, errors);
        if (typeof o.hash !== "string" || !/^[0-9a-f]{12}$/.test(o.hash)) errors.push(`${q}.hash: must be 12 hex digits`);
        curves(o, q);
      });
  }
  if (v.measured_on !== undefined) oneOf(v, "measured_on", MEASURED_ON, p, errors);
  if (v.ref !== undefined) oneOf(v, "ref", TRACE_REFS, p, errors);
}

function validateCommon(d: Record<string, unknown>, errors: Errors) {
  str(d, "brand", "", errors, true, NAME_MAX);
  str(d, "model", "", errors, true, NAME_MAX);
  str(d, "notes", "", errors, false, NOTE_MAX);
  num(d, "size_in", "", errors, false);
  oneOf(d, "status", STATUSES, "", errors);
  validatePhysical(d.physical, errors);
  validateSources(d.sources, errors);
}

/** Returns a list of human-readable problems; empty means valid. */
export function validateDriver(data: unknown): Errors {
  const errors: Errors = [];
  if (!isObj(data)) return ["file must contain a JSON object"];
  checkKeys(data, ["brand", "model", "type", "nominal_ohms", "size_in", "ts", "physical", "sources", "status", "notes", "inconsistency_reason", "plausibility_note", "voice_coils", "ts_wiring", "form", "waveguide", "files", "traced"], "", errors);
  if (data.form !== undefined) oneOf(data, "form", DRIVER_FORMS, "", errors);
  if (data.waveguide !== undefined && typeof data.waveguide !== "boolean") errors.push("waveguide: must be true or false");
  validateFiles(data.files, errors);
  validateTraced(data.traced, errors);
  if (data.voice_coils !== undefined && data.voice_coils !== 1 && data.voice_coils !== 2) {
    errors.push("voice_coils: must be 1 or 2");
  }
  if (data.voice_coils === 2) {
    oneOf(data, "ts_wiring", ["series", "parallel"], "", errors);
  } else if (data.ts_wiring !== undefined) {
    errors.push('ts_wiring: only for dual voice coil drivers (set "voice_coils": 2)');
  }
  validateCommon(data, errors);
  str(data, "inconsistency_reason", "", errors, false, NOTE_MAX);
  str(data, "plausibility_note", "", errors, false, NOTE_MAX);
  oneOf(data, "type", DRIVER_TYPES, "", errors);
  num(data, "nominal_ohms", "", errors, true);

  const ts = data.ts;
  if (!isObj(ts)) {
    errors.push("ts: required object with Thiele/Small parameters");
  } else {
    const tweeter = data.type === "tweeter";
    // Tweeter datasheets often give Mms/Cms and Bl instead of Vas and Qes: those may be left out when they follow.
    const required = tweeter ? ["fs", "re", "sd_cm2"] : ["fs", "qms", "qes", "vas_l", "re", "sd_cm2"];
    const optional = tweeter
      ? ["qms", "qes", "vas_l", "qts", "le_mh", "l2_mh", "r2_ohm", "bl", "mms_g", "xmax_mm", "pe_w", "cms_mm_per_n"]
      : ["qts", "le_mh", "l2_mh", "r2_ohm", "bl", "mms_g", "xmax_mm", "pe_w"];
    checkKeys(ts, [...required, ...optional], "ts", errors);
    for (const k of required) num(ts, k, "ts", errors, true);
    for (const k of optional) num(ts, k, "ts", errors, false);
    if (tweeter) {
      const has = (k: string) => typeof ts[k] === "number";
      const mass = has("mms_g") || has("cms_mm_per_n");
      const gaps: string[] = [];
      if (!has("vas_l") && !mass) gaps.push("ts.vas_l: required (or give mms_g or cms_mm_per_n, and it's worked out)");
      const qes = has("qes") || (has("bl") && (mass || has("vas_l"))) || (has("qts") && has("qms"));
      const qms = has("qms") || (has("qts") && qes);
      if (!qes) gaps.push("ts.qes: required (or give bl with mms_g, or qts with qms)");
      if (!qms) gaps.push("ts.qms: required (or give qts with qes)");
      // A tweeter linking the maker's response file is usable without a simulation ("files only").
      const response =
        (Array.isArray(data.files) && data.files.some((f) => isObj(f) && (f.kind === "frd" || f.kind === "zip"))) ||
        (isObj(data.traced) && typeof data.traced.frd === "string");
      if (gaps.length && !response) errors.push(...gaps.map((g) => `${g}; or link the maker's FRD (files) to list it as files only`));
    }
    if ((ts.l2_mh === undefined) !== (ts.r2_ohm === undefined)) errors.push("ts: l2_mh and r2_ohm go together (give both or neither)");
  }
  return errors.map((e) => e.replace(/^\./, ""));
}

export function validatePassiveRadiator(data: unknown): Errors {
  const errors: Errors = [];
  if (!isObj(data)) return ["file must contain a JSON object"];
  checkKeys(data, ["brand", "model", "type", "size_in", "params", "physical", "sources", "status", "notes", "plausibility_note"], "", errors);
  validateCommon(data, errors);
  str(data, "plausibility_note", "", errors, false, NOTE_MAX);
  if (data.type !== "passive-radiator") errors.push('type: must be "passive-radiator"');

  const p = data.params;
  if (!isObj(p)) {
    errors.push("params: required object");
  } else {
    const required = ["mms_g", "sd_cm2"];
    const optional = ["xmax_mm", "xmech_mm", "fs", "qms", "vas_l", "cms_mm_per_n", "max_added_mass_g"];
    checkKeys(p, [...required, ...optional], "params", errors);
    for (const k of required) num(p, k, "params", errors, true);
    for (const k of optional) num(p, k, "params", errors, false);
    if (p.fs === undefined && p.vas_l === undefined && p.cms_mm_per_n === undefined) {
      errors.push("params: give at least one of fs, vas_l or cms_mm_per_n so compliance can be calculated");
    }
    if (p.xmax_mm === undefined && p.xmech_mm === undefined) {
      errors.push("params: give xmax_mm (linear excursion), xmech_mm (mechanical limit) or both");
    }
    if (typeof p.xmax_mm === "number" && typeof p.xmech_mm === "number" && p.xmech_mm < p.xmax_mm) {
      errors.push("params.xmech_mm: the mechanical limit can't be smaller than xmax_mm");
    }
  }
  return errors.map((e) => e.replace(/^\./, ""));
}

export function validateBrand(data: unknown): Errors {
  const errors: Errors = [];
  if (!isObj(data)) return ["file must contain a JSON object"];
  checkKeys(data, ["name", "website", "country", "licence"], "", errors);
  str(data, "name", "", errors, true, NAME_MAX);
  str(data, "website", "", errors, false);
  str(data, "country", "", errors, false);
  str(data, "licence", "", errors, false);
  return errors.map((e) => e.replace(/^\./, ""));
}

/** Lowercase letters, digits and single hyphens. */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
