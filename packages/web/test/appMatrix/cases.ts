/**
 * The app matrix's cases (#1570): what varies, how a case is picked, and how its project is built
 * the way the app builds it (the start screen's first way, then Add a way through `addWayStep`, the
 * cabinet's step after each). Each case has a key made of its choices and its own seed, so adding an
 * option never reshuffles the other cases, and KNOWN is kept per case key.
 */
import { withDriver } from "../../src/assistant.ts";
import { addWayStep } from "../../src/addWayStep.ts";
import { cabinetStep, setBuiltAs } from "../../src/cabinet.ts";
import { newWayFields } from "../../src/newWayFields.ts";
import { sizeAllForDriver } from "../../src/presets.ts";
import { canonical, setRole, setWayXo, viewOf, type WayRole } from "../../src/speaker.ts";
import { newDesignFor } from "../../src/newLine.ts";
import { DEFAULT_STATE, type AppState, type DesignKind, type DesignState } from "../../src/state.ts";
import { addSpeakerFile } from "../../src/speaker.ts";
import { withDbCurves } from "../../src/dbCurves.ts";
import { PRESETS, type PresetId } from "../../src/crossoverPreset.ts";
import { asCompare } from "../../src/state.ts";
import { simulateSpeaker } from "../../src/speakerSim.ts";
import { packedFile } from "./run.ts";
import { unpackCurve } from "../../src/curveCodec.ts";
import { ALL_DRIVERS, curvesFor, drawFor, driverFor } from "./drivers.ts";

/** Way sets, lowest way first. */
export const SETS: { name: string; roles: WayRole[]; mtm?: boolean }[] = [
  { name: "1-way", roles: ["woofer"] },
  { name: "sub alone", roles: ["subwoofer"] },
  { name: "2-way", roles: ["woofer", "tweeter"] },
  { name: "2-way, mid-bass", roles: ["midbass", "tweeter"] },
  { name: "MTM", roles: ["midbass", "tweeter"], mtm: true },
  { name: "3-way", roles: ["woofer", "mid", "tweeter"] },
  { name: "3-way with a sub", roles: ["subwoofer", "midbass", "tweeter"] },
  { name: "4-way", roles: ["subwoofer", "woofer", "mid", "tweeter"] },
  {
    name: "5-way",
    roles: ["subwoofer", "woofer", "mid", "tweeter", "supertweeter"],
  },
];

/** The lowest way's box. Bandpass, line, IB and open baffle only for a speaker of one way (a multi-way speaker is built as a box). */
export const BOXES: {
  name: string;
  kind: DesignKind;
  order?: "4" | "6s" | "6p";
  oneWay?: boolean;
}[] = [
  { name: "sealed", kind: "sealed" },
  { name: "ported", kind: "vented" },
  { name: "PR", kind: "pr" },
  { name: "4th-order bandpass", kind: "bandpass", order: "4", oneWay: true },
  {
    name: "6th-order series bandpass",
    kind: "bandpass",
    order: "6s",
    oneWay: true,
  },
  {
    name: "6th-order parallel bandpass",
    kind: "bandpass",
    order: "6p",
    oneWay: true,
  },
  { name: "transmission line", kind: "line", oneWay: true },
  { name: "infinite baffle", kind: "ib", oneWay: true },
  { name: "open baffle", kind: "ob", oneWay: true },
];

/** The higher boxed ways' box (mids and up are sealed; woofers and mid-basses vary). */
export const UPPER: { name: string; kind: "sealed" | "vented" | "pr" }[] = [
  { name: "upper sealed", kind: "sealed" },
  { name: "upper ported", kind: "vented" },
  { name: "upper PR", kind: "pr" },
];

export const DRIVES: {
  name: string;
  drive: "watts" | "volts";
  value: number;
}[] = [
  { name: "1 W", drive: "watts", value: 1 },
  { name: "2.83 V", drive: "volts", value: 2.83 },
  { name: "100 W", drive: "watts", value: 100 },
  { name: "20 V", drive: "volts", value: 20 },
];

/** System › Settings: the cable and amplifier's resistance, and how watts are turned into volts. */
export const COILS: {
  name: string;
  rg: number;
  driveModel: "circuit" | "winisd";
}[] = [
  { name: "Rg 0", rg: 0, driveModel: "circuit" },
  { name: "Rg 0.5 Ω", rg: 0.5, driveModel: "circuit" },
  { name: "Rg 0.5 Ω into coil + cable", rg: 0.5, driveModel: "winisd" },
];

/** Drivers on a one-way speaker. */
export const COUNTS: {
  name: string;
  drivers: 1 | 2;
  wiring: "parallel" | "series";
}[] = [
  { name: "one driver", drivers: 1, wiring: "parallel" },
  { name: "two in parallel", drivers: 2, wiring: "parallel" },
  { name: "two in series", drivers: 2, wiring: "series" },
];

export const UNITS = ["metric", "imperial"] as const;

/**
 * How the ways are put together: each its own box; a second woofer on the main woofer's driver
 * (copyOfWay), in a box of its own or sharing the woofer's (2.5-way); the mid set to Built as Box,
 * a box inside the woofer's (Build); the top way muted in System.
 */
export const TOPOS: {
  name: string;
  need: "none" | "woofer" | "chamber" | "multi";
}[] = [
  { name: "own boxes", need: "none" },
  { name: "2.5-way, shared box", need: "woofer" },
  { name: "2.5-way, own box", need: "woofer" },
  { name: "mid in the woofer's box", need: "chamber" },
  { name: "top way muted", need: "multi" },
];

/**
 * Where the ways' response comes from (two ways up): as picked (a driver with traced datasheet curves
 * gives them to its way, as App's giveCurves does), simulated only (curves swapped out), the lowest
 * way on its datasheet (response and impedance files), every way measured (synthetic files made from
 * its own simulation on this speaker).
 */
export const SOURCES = ["traced curves as picked", "simulated only", "lowest way on its datasheet", "measured on the speaker"] as const;

/** System's Crossover card: the starting point's preset and options, and what the user does to it after. */
export const XOS: {
  name: string;
  preset?: PresetId;
  points?: number;
  invert?: boolean;
  pad?: number;
  zobels?: boolean;
  bsc?: boolean;
  round?: "E12" | "E24";
}[] = [
  { name: "LR4" },
  ...PRESETS.filter((p) => p.id !== "LR4").map((p) => ({
    name: p.label,
    preset: p.id,
  })),
  { name: "typed points × 1.3", points: 1.3 },
  { name: "every way inverted", invert: true },
  { name: "top way padded −6 dB", pad: -6 },
  { name: "Zobels and baffle step", zobels: true, bsc: true },
  { name: "rounded to E12", round: "E12" },
  { name: "rounded to E24", round: "E24" },
];

const coneMm = (s: AppState) => Math.round(Math.sqrt((4 * (s.ts.sd_cm2 ?? 100)) / Math.PI) * 10 * 1.05);

/** Settings that fork the maths (the whole speaker's, or the lowest way's driver and box). */
export const FORKS: { name: string; apply: (s: AppState) => AppState }[] = [
  { name: "plain", apply: (s) => s },
  {
    name: "Qa makes the box act bigger",
    apply: (s) => ({ ...s, settings: { ...s.settings, qaVolume: true } }),
  },
  {
    name: "line SPL from power",
    apply: (s) => ({ ...s, settings: { ...s.settings, lineSpl: "power" } }),
  },
  {
    name: "ports as pipes",
    apply: (s) => ({ ...s, settings: { ...s.settings, portModel: "pipe" } }),
  },
  {
    name: "F3 from the peak",
    apply: (s) => ({ ...s, settings: { ...s.settings, f3From: "peak" } }),
  },
  {
    name: "port heard after its length",
    apply: (s) => ({
      ...s,
      settings: { ...s.settings, ventPlacement: "portLength" },
    }),
  },
  {
    name: "EQ",
    apply: (s) => ({
      ...s,
      eq: [
        {
          id: "e1",
          on: true,
          target: "all",
          type: "peak",
          freq: 60,
          gain_db: 4,
          q: 1.2,
        },
      ],
    }),
  },
  {
    name: "high-pass",
    apply: (s) => ({
      ...s,
      highPass: { ...s.highPass, on: true, freq: 25, order: 2 },
    }),
  },
  {
    name: "low-pass",
    apply: (s) => ({ ...s, lowPass: { ...s.lowPass, on: true } }),
  },
  {
    name: "compare driver",
    apply: (s) => ({
      ...s,
      compare: {
        ...asCompare(s),
        driverName: "Compared",
        ts: { ...s.ts, fs: (s.ts.fs ?? 30) * 1.2 },
      },
    }),
  },
  {
    name: "coil at 100 °C",
    apply: (s) => ({
      ...s,
      settings: { ...s.settings, coilMode: "fixed", coilTemp_C: 100 },
    }),
  },
  {
    name: "coil heated by the drive",
    apply: (s) => ({ ...s, settings: { ...s.settings, coilMode: "heated" } }),
  },
  { name: "isobaric", apply: (s) => ({ ...s, isobaric: true }) },
  {
    name: "dual voice coil in series",
    apply: (s) => ({
      ...s,
      dvc: { on: true, entered: "parallel", wired: "series" },
    }),
  },
  {
    name: "stuffed",
    apply: (s) => ({
      ...s,
      designs: s.designs.map((d) =>
        d.kind === "sealed" || d.kind === "vented" || d.kind === "pr"
          ? ({
              ...d,
              stuffing: { mode: "fill", gL: 12, gain_pct: 20, qa: 30 },
            } as DesignState)
          : d,
      ),
    }),
  },
  {
    name: "incomplete T/S (no Vas)",
    apply: (s) => ({ ...s, ts: { ...s.ts, vas_l: undefined } }),
  },
  {
    name: "typed cutout",
    apply: (s) => ({
      ...s,
      volume: { ...s.volume, driverCutout_mm: coneMm(s) },
    }),
  },
];

/** Which driver of each role's list (drivers.ts). */
export const VARIANTS = [0, 1, 2, 3];

export interface Pick {
  set: number;
  variant: number;
  box: number;
  upper: number;
  drive: number;
  coil: number;
  count: number;
  units: number;
  topo: number;
  source: number;
  xo: number;
  fork: number;
}

export const SIZES: Record<keyof Pick, number> = {
  set: SETS.length,
  variant: VARIANTS.length,
  box: BOXES.length,
  upper: UPPER.length,
  drive: DRIVES.length,
  coil: COILS.length,
  count: COUNTS.length,
  units: UNITS.length,
  topo: TOPOS.length,
  source: SOURCES.length,
  xo: XOS.length,
  fork: FORKS.length,
};
/** The dimensions added in Part 1's second pass vary one at a time on these way sets only (2-way, 3-way; one way for the forks), to keep the run short; the random draws cover the rest. */
const ONLY_ON: Partial<Record<keyof Pick, number[]>> = {
  topo: [2, 5],
  source: [2, 5],
  xo: [2, 5],
  fork: [0, 2],
};
const DIMS = Object.keys(SIZES) as (keyof Pick)[];

/** Whether way set `set` can take topology `t`. */
function topoFits(set: number, t: number): boolean {
  const { roles, mtm } = SETS[set]!;
  switch (TOPOS[t]!.need) {
    case "none":
      return true;
    case "woofer":
      return !mtm && roles[0] === "woofer" && roles.length > 1 && roles.length < 5;
    case "chamber":
      return !mtm && roles.slice(1).some((r) => r === "mid" || r === "midbass");
    case "multi":
      return roles.length > 1;
  }
}

/** Whether the lowest way's driver has traced response and impedance (for "on its datasheet"). */
const datasheetFits = (p: Pick) => {
  const c = curvesFor(driverFor(SETS[p.set]!.roles[0]!, VARIANTS[p.variant]!).id);
  return !!c?.file.frd && !!c.file.zma;
};

/** A whole-database run's draw for a pick (APP_MATRIX_DRIVERS=all). */
const drawSeed = (p: Pick) => seedOf(`${p.set}.${p.variant}.${p.drive}.${p.coil}.${p.units}.${p.fork}`);

/** The drivers a pick uses, by role, as "role id" (named in a whole-database run's failures). */
function drawnDrivers(p: Pick): string {
  drawFor(drawSeed(p));
  return [...new Set(SETS[p.set]!.roles)].map((r) => `${r} ${driverFor(r, VARIANTS[p.variant]!).id}`).join(", ");
}

/** A pick that makes sense: one-way-only boxes and driver counts only on one-way sets; the speaker-level options from two ways up. */
export function valid(p: Pick): Pick {
  // A whole-database run draws the case's drivers from the choices valid() never changes, so valid() and build() draw the same.
  if (ALL_DRIVERS) drawFor(drawSeed(p));
  const oneWay = SETS[p.set]!.roles.length === 1;
  const v = {
    ...p,
    box: !oneWay && BOXES[p.box]!.oneWay ? 0 : p.box,
    count: oneWay ? p.count : 0,
    upper: oneWay ? 0 : p.upper,
    topo: topoFits(p.set, p.topo) ? p.topo : 0,
    source: oneWay ? 0 : p.source,
    xo: oneWay ? 0 : p.xo,
  };
  if (SOURCES[v.source] === "lowest way on its datasheet" && !datasheetFits(v)) v.source = 0;
  return v;
}

/** A case's key: its choices (the second pass's only when not the first option, so first-pass keys stay as they were). */
export const keyOf = (p: Pick): string =>
  DIMS.filter((k) => !(k in ONLY_ON) || p[k] !== 0)
    .map((k) => `${k}${p[k]}`)
    .join(".");
export const nameOf = (p: Pick): string =>
  [
    SETS[p.set]!.name,
    ALL_DRIVERS ? `drivers ${drawnDrivers(p)}` : `drivers #${VARIANTS[p.variant]}`,
    BOXES[p.box]!.name,
    SETS[p.set]!.roles.length > 1 ? UPPER[p.upper]!.name : COUNTS[p.count]!.name,
    DRIVES[p.drive]!.name,
    COILS[p.coil]!.name,
    UNITS[p.units],
    ...(p.topo ? [TOPOS[p.topo]!.name] : []),
    ...(p.source ? [SOURCES[p.source]] : []),
    ...(p.xo ? [XOS[p.xo]!.name] : []),
    ...(p.fork ? [FORKS[p.fork]!.name] : []),
  ].join(" · ");

/** A small repeatable random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** A string's seed (FNV-1a). */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * The picks to run: every way set with each option changed on its own from the plain case, then
 * `sample` more, each drawn from its own seed (`sample-<n>`), so the n-th draw stays the same
 * whatever else is added.
 */
export function picks(sample: number): Pick[] {
  const out = new Map<string, Pick>();
  const add = (p: Pick) => {
    const v = valid(p);
    out.set(keyOf(v), v);
  };
  const plain = (set: number): Pick => ({
    set,
    variant: 0,
    box: 0,
    upper: 0,
    drive: 0,
    coil: 0,
    count: 0,
    units: 0,
    topo: 0,
    source: 0,
    xo: 0,
    fork: 0,
  });
  for (let set = 0; set < SIZES.set; set++) {
    add(plain(set));
    for (const dim of DIMS) if (dim !== "set" && (ONLY_ON[dim]?.includes(set) ?? true)) for (let k = 0; k < SIZES[dim]; k++) add({ ...plain(set), [dim]: k });
  }
  for (let n = 0; n < sample; n++) {
    const r = rng(seedOf(`sample-${n}`));
    const p = Object.fromEntries(DIMS.map((d) => [d, Math.floor(r() * SIZES[d])])) as unknown as Pick;
    add(p);
  }
  return [...out.values()];
}

/** The way's box of `kind`, sized for its driver (the app's Size all boxes), as the one in the speaker. */
function withKind(s: AppState, k: number, kind: DesignKind, order?: "4" | "6s" | "6p"): AppState {
  const view = viewOf(s, k);
  let designs = view.designs;
  let d = designs.find((x) => x.kind === kind);
  if (!d) {
    d = newDesignFor(view, kind);
    if (d.kind === "bandpass" && order) d = { ...d, order } as DesignState;
    designs = [...designs, d];
  } else if (d.kind === "bandpass" && order) {
    const id = d.id;
    designs = designs.map((x) => (x.id === id ? ({ ...x, order } as DesignState) : x));
  }
  let next = canonical({ ...view, designs });
  if (k === 0) next = sizeAllForDriver(next).state;
  return setWayXo(next, k, { inSpeaker: d.id });
}

/** The project of a pick, built as the app builds it. */
export function build(p0: Pick): AppState {
  const p = valid(p0);
  const set = SETS[p.set]!;
  const count = COUNTS[p.count]!;
  const roles = set.roles;
  const first = driverFor(roles[0]!, VARIANTS[p.variant]!);
  // The first way: a project of its own, as the start screen makes it.
  let s: AppState = withDriver(DEFAULT_STATE, first.driver);
  s = {
    ...s,
    ...newWayFields(DEFAULT_STATE, first.driver, "sealed", count.drivers),
    drivers: count.drivers,
    wiring: count.wiring,
  };
  const r0 = setRole(s, 0, roles[0]!);
  if (typeof r0 === "string") throw new Error(r0);
  s = cabinetStep(withKind(r0, 0, BOXES[p.box]!.kind, BOXES[p.box]!.order));
  for (const [i, role] of roles.entries()) {
    if (i === 0) continue;
    const d = driverFor(role, VARIANTS[p.variant]!);
    const boxed = role !== "tweeter" && role !== "supertweeter";
    const r = addWayStep(
      s,
      {
        role,
        id: d.id,
        box: boxed ? "sealed" : "none",
        drivers: set.mtm && role !== "tweeter" ? 2 : 1,
      },
      d.driver,
    );
    if (typeof r === "string") throw new Error(`${nameOf(p)}: ${r}`);
    s = cabinetStep(r.least?.state ?? r.state);
    // Woofers and mid-basses above the lowest way take the case's upper box kind; mids stay sealed.
    if (boxed && role !== "mid" && UPPER[p.upper]!.kind !== "sealed") s = cabinetStep(withKind(s, r.index, UPPER[p.upper]!.kind));
  }
  // An MTM with one way: the lowest way has the pair.
  if (set.mtm && roles.length > 1) s = cabinetStep({ ...s, drivers: 2 });
  s = withTopo(s, p, first);
  s = cabinetStep(FORKS[p.fork]!.apply(s));
  s = withSource(s, p);
  const drive = DRIVES[p.drive]!;
  const coil = COILS[p.coil]!;
  s = {
    ...s,
    drive: drive.drive,
    ...(drive.drive === "watts" ? { power: drive.value } : { volts: drive.value }),
    settings: {
      ...s.settings,
      rg: coil.rg,
      driveModel: coil.driveModel,
      units: UNITS[p.units]!,
    },
  };
  return cabinetStep(s);
}

/** The case's topology (TOPOS): a second woofer (copyOfWay), a shared box, a chamber. Muting is System's (runCase). */
function withTopo(s0: AppState, p: Pick, first: { id: string; driver: Parameters<typeof addWayStep>[2] }): AppState {
  const t = TOPOS[p.topo]!;
  let s = s0;
  if (t.need === "woofer") {
    const r = addWayStep(s, { role: "woofer", id: first.id, box: "sealed", drivers: 1 }, first.driver);
    if (typeof r === "string") throw new Error(`${nameOf(p)}: ${r}`);
    s = cabinetStep(r.least?.state ?? r.state);
    if (p.topo === 1)
      s = cabinetStep(
        setWayXo(s, r.index, {
          sharesBoxWith: canonical(s).speaker.ways[0]!.id,
        }),
      );
  } else if (t.need === "chamber") {
    const ways = canonical(s).speaker.ways;
    const k = ways.findIndex((w, i) => i > 0 && (w.role === "mid" || w.role === "midbass"));
    s = cabinetStep(setBuiltAs(s, k, "box"));
  }
  return s;
}

/** The ways' response data (SOURCES), from two ways up. */
function withSource(s0: AppState, p: Pick): AppState {
  let s = canonical(s0);
  const n = s.speaker.ways.length;
  if (n < 2) return s;
  const src = SOURCES[p.source]!;
  if (src === "traced curves as picked" || src === "lowest way on its datasheet") {
    // App's giveCurves: every way whose driver has traced curves gets them once.
    for (let i = 0; i < n; i++) {
      const id = viewOf(s, i).driverOrigin;
      const c = id ? curvesFor(id) : null;
      if (id && c) s = withDbCurves(s, i, id, c.model, c.hash, c.file);
    }
  }
  if (src === "lowest way on its datasheet") {
    // The Response chip set to Datasheet: the traced response and impedance, no box.
    const id = viewOf(s, 0).driverOrigin!;
    const c = curvesFor(id)!;
    const zma = "00000000000000ff";
    const r = addSpeakerFile(s, zma, {
      name: "datasheet.zma",
      kind: "zma",
      curve: unpackCurve(c.file.zma!).curve,
    });
    if (typeof r === "string") throw new Error(r);
    const w = canonical(r).speaker.ways[0]!;
    s = setWayXo(r, 0, { source: { ...w.source, kind: "datasheet", zma } });
  }
  if (src === "measured on the speaker") {
    // Synthetic measurements: each way's own simulated response on this baffle and its impedance.
    const res = simulateSpeaker(s, { file: packedFile(s) });
    res.ways.forEach((w, i) => {
      if (!w.source || !w.zBank) return;
      const f = res.f.slice();
      const frd = `00000000000000${i}a`;
      const zma = `00000000000000${i}b`;
      let r = addSpeakerFile(s, frd, {
        name: `way ${i}.frd`,
        kind: "frd",
        curve: {
          f,
          v: w.source.map((c) => 20 * Math.log10(Math.hypot(c.re, c.im))),
          phase: w.source.map((c) => (Math.atan2(c.im, c.re) * 180) / Math.PI),
        },
      });
      if (typeof r === "string") throw new Error(r);
      r = addSpeakerFile(r, zma, {
        name: `way ${i}.zma`,
        kind: "zma",
        curve: {
          f,
          v: w.zBank.map((c) => Math.hypot(c.re, c.im)),
          phase: w.zBank.map((c) => (Math.atan2(c.im, c.re) * 180) / Math.PI),
        },
      });
      if (typeof r === "string") throw new Error(r);
      s = setWayXo(r, i, {
        source: {
          kind: "measured",
          splice_hz: null,
          frd,
          zma,
          measuredOn: "speaker",
          phase: "minimum",
        },
      });
    });
  }
  return cabinetStep(s);
}

/** What System does to the case after it is built (runCase): the muted way, the Crossover card's options. */
export const runOptsOf = (p0: Pick) => {
  const p = valid(p0);
  return { muteTop: TOPOS[p.topo]!.name === "top way muted", xo: XOS[p.xo]! };
};
