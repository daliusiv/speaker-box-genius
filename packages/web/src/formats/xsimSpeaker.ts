/**
 * An XSim design (formats/xsim.ts) as a new multi-way speaker: one way per driver bank, its
 * parts as the way's network, the driver's FRD/ZMA as its source (measured on this speaker),
 * polarity and XSim's delay carried over, a driver's gain put into its response (#1893). Files the design names but doesn't hold come
 * from the files the user picks, matched by name.
 */
import { parseCurve, type Curve, type Part } from "@sbg/engine";
import { fileId } from "../fileStore.ts";
import { addSpeakerFile, DEFAULT_LISTENING, DEFAULT_SOURCE, LEVEL_DB_RANGE, newWay, newWayXo, rolesOk, type WayRole, type WayXo } from "../speaker.ts";
import { DEFAULT_STATE, type AppState } from "../state.ts";
import type { Dxo, XsimRefusal, XsimResult } from "./xsim.ts";

/**
 * XSim's speed of sound (m/s): XSim 4 shows the delay in inches and saves it in seconds at
 * 344 m/s (10 in → 0.000738373569770395 s; laptop check, 27 Nov 2026).
 */
const C_SOUND = 344;

export interface XsimWayReport {
  role: WayRole;
  /** The driver's name, else its FRD file's. */
  name: string;
  drivers: number;
  wiring: "single" | "parallel" | "series";
  frd: { name: string; state: "inside" | "loaded" | "missing" | "unreadable" };
  zma: { name: string; state: "inside" | "loaded" | "missing" | "unreadable" };
  invert: boolean;
  levelDb: number;
  /** Behind the others by this much (mm), from XSim's delay. */
  delayMm: number;
  hilbert: boolean;
  network: WayXo["network"];
}

export interface XsimSpeaker {
  state: AppState;
  /** Original text of each file used, by id (for the browser's file store). */
  texts: Record<string, string>;
  ways: XsimWayReport[];
  /** File names the design needs and nobody has given yet. */
  missing: string[];
  notes: string[];
}

/** Roles from the lowest way up, for 1 to 5 ways. */
export const ROLES_BY_COUNT: WayRole[][] = [[], ["woofer"], ["woofer", "tweeter"], ["woofer", "mid", "tweeter"], ["woofer", "midbass", "mid", "tweeter"], ["woofer", "midbass", "mid", "tweeter", "supertweeter"]];

const base = (name: string) => name.split(/[\\/]/).pop()!.trim().toLowerCase();

/**
 * Where a response sits (Hz): the geometric middle of the band within 6 dB of its loudest.
 * Used to put the ways in order, lowest first.
 */
export function bandCentre(c: Curve): number {
  const peak = Math.max(...c.v);
  const f = c.f.filter((_, i) => c.v[i]! >= peak - 6);
  return f.length ? Math.sqrt(f[0]! * f[f.length - 1]!) : 1000;
}

/**
 * XSim adds its delay to the driver's own phase. Where that phase is the file's (not derived),
 * the app uses the file's phase as is, so the delay goes into the file: phase − 360·f·τ.
 */
export function withDelay(text: string, seconds: number): string {
  if (!seconds) return text;
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim().split(/[\s,;]+/);
      if (t.length < 3 || !/^[-+]?\.?\d/.test(t[0]!)) return line;
      const f = Number(t[0]);
      const ph = Number(t[2]);
      if (!Number.isFinite(f) || !Number.isFinite(ph)) return line;
      let p = ph - 360 * f * seconds;
      p = ((((p + 180) % 360) + 360) % 360) - 180;
      return [t[0], t[1], p.toFixed(3), ...t.slice(3)].join("\t");
    })
    .join("\n");
}

const inRange = (db: number) => Math.max(LEVEL_DB_RANGE[0], Math.min(LEVEL_DB_RANGE[1], db));

/**
 * A driver's gain in XSim corrects its measurement (files taken at other distances or drives), so it is part of
 * the driver's response, not a level: it goes into the file, and Match levels and Build crossover match with it.
 */
export function withGain(c: Curve, db: number): string {
  return c.f.map((f, i) => [f, Number((c.v[i]! + db).toFixed(4)), ...(c.phase ? [c.phase[i]!] : [])].join("\t")).join("\n");
}

/**
 * The speaker. `picked` are files the user loaded for names the design only refers to
 * (matched by file name, case and folder ignored).
 */
export async function xsimSpeaker(d: Dxo, r: XsimResult, picked: { name: string; text: string }[] = []): Promise<XsimSpeaker> {
  const notes = [...r.notes];
  const byName = new Map(picked.map((p) => [base(p.name), p.text]));
  const texts: Record<string, string> = {};
  const missing = new Set<string>();

  type Got = { id: string | null; curve: Curve | null; state: XsimWayReport["frd"]["state"]; name: string };
  const load = async (name: string, inside: string | null, kind: "frd" | "zma", delayS: number, gainDb = 0): Promise<Got> => {
    let text = inside;
    let state: Got["state"] = "inside";
    if (text === null && name) {
      text = byName.get(base(name)) ?? null;
      state = "loaded";
    }
    if (text === null) {
      if (name) missing.add(name);
      return { id: null, curve: null, state: "missing", name };
    }
    if (kind === "frd") text = withDelay(text, delayS);
    let curve: Curve;
    try {
      curve = parseCurve(text, kind === "frd" ? "spl" : "impedance", 10, { phase: true });
    } catch {
      return { id: null, curve: null, state: "unreadable", name };
    }
    if (gainDb) {
      text = withGain(curve, gainDb);
      curve = parseCurve(text, "spl", 10, { phase: true });
    }
    const id = await fileId(text);
    texts[id] = text;
    return { id, curve, state, name };
  };

  // Each way's driver and files.
  const loaded = await Promise.all(
    r.ways.map(async (w) => {
      const x = d.drivers[w.drivers[0]!]!;
      // Delay units: seconds (XSim 4 shows inches, saves seconds at 344 m/s).
      const delayS = x.delay;
      // A derived (Hilbert) phase is the app's minimum phase; the delay then becomes the driver
      // sitting further back. A file's own phase is used as is, with the delay put into it.
      const frd = await load(x.frdName, x.frd, "frd", x.hilbert ? 0 : delayS, inRange(w.levelDb));
      const zma = await load(x.zmaName, x.zma, "zma", 0);
      return { w, x, frd, zma, delayS };
    }),
  );

  // Lowest way first: by where each response sits; without one, where it was in the file.
  const order = loaded.map((l, i) => ({ l, i, c: l.frd.curve ? bandCentre(l.frd.curve) : null }));
  order.sort((a, b) => (a.c !== null && b.c !== null ? a.c - b.c : a.i - b.i));
  const roles = ROLES_BY_COUNT[order.length] ?? [];
  if (!rolesOk(roles)) throw new Error("XSim import: no roles for this many ways.");

  const ways: WayXo[] = [];
  const fields = [] as ReturnType<typeof newWay>[];
  const report: XsimWayReport[] = [];
  order.forEach(({ l }, k) => {
    const { w, x, frd, zma, delayS } = l;
    const xo = newWayXo(`w${k + 1}`, roles[k]!);
    xo.network = w.network;
    xo.invert = w.invert;
    // With no response to put the gain into, it stays the way's level.
    const gain = inRange(w.levelDb);
    if (!frd.id) xo.level_db = gain;
    if (gain !== w.levelDb) notes.push(`${label(x)}: level ${w.levelDb.toFixed(1)} dB held to ${gain} dB (the app's range).`);
    const delayMm = x.hilbert ? delayS * C_SOUND * 1000 : 0;
    // XSim has no baffle geometry: the drivers sum as written, so no estimated acoustic centres.
    xo.offset_mm = Math.max(-100, Math.min(300, delayMm));
    if (frd.id) xo.source = { ...DEFAULT_SOURCE, kind: "measured", frd: frd.id, zma: zma.id, measuredOn: "speaker", phase: x.hilbert ? "minimum" : "timed" };
    else notes.push(`${label(x)}: no response file, so its parts only (load the file on the way later).`);
    ways.push(xo);
    // No driver parameters: XSim's design is its files. With the new project's default driver
    // left in, the app would simulate that driver's box and use its impedance below 3 × Fs.
    fields.push(
      newWay({
        driverName: label(x),
        driverBrand: "",
        ts: { ...DEFAULT_STATE.ts, fs: undefined, qms: undefined, qes: undefined, vas_l: undefined },
        drivers: w.drivers.length,
        wiring: w.wiring === "series" ? "series" : "parallel",
      }),
    );
    report.push({
      role: roles[k]!,
      name: label(x),
      drivers: w.drivers.length,
      wiring: w.wiring,
      frd: { name: frd.name, state: frd.state },
      zma: { name: zma.name, state: zma.state },
      invert: w.invert,
      levelDb: w.levelDb,
      delayMm: x.hilbert ? delayMm : delayS * C_SOUND * 1000,
      hilbert: x.hilbert,
      network: w.network,
    });
  });
  for (const l of loaded) {
    for (const f of [l.frd, l.zma]) if (f.state === "unreadable") notes.push(`${f.name} couldn't be read as a ${f === l.frd ? "response" : "impedance"} file.`);
  }

  // A new project: the first way's fields on top, the rest in the speaker block.
  const [first, ...others] = fields;
  let state: AppState = {
    ...DEFAULT_STATE,
    ...first!,
    drive: "volts",
    volts: Math.round(d.vrms * 1000) / 1000 || DEFAULT_STATE.volts,
    speaker: { ways, others, crossover: {}, listening: { ...DEFAULT_LISTENING }, files: {} },
  };
  for (const l of loaded) {
    for (const [f, kind] of [[l.frd, "frd"], [l.zma, "zma"]] as const) {
      if (!f.id || !f.curve) continue;
      const next = addSpeakerFile(state, f.id, { name: f.name, kind, curve: f.curve });
      if (typeof next === "string") notes.push(next);
      else state = next;
    }
  }
  return { state, texts, ways: report, missing: [...missing], notes };
}

const label = (x: Dxo["drivers"][number]) => x.name || x.frdName.replace(/\.[a-z]+$/i, "") || x.ref;

/** A value as a parts list writes it (3 significant figures, no trailing zeros). */
export const num = (v: number, d = 2) => String(Number(v.toPrecision(3)) === Math.round(v) ? Math.round(v) : Number(v.toFixed(d)));
const R = (v = 0) => `${num(v)} Ω`;
const L = (p: Part) => `${num(p.L ?? 0)} mH${p.rL ? ` (${num(p.rL)} Ω)` : ""}`;
const C = (v = 0) => `${num(v, 1)} µF`;

/** One part, the way a parts list writes it. */
export function partText(p: Part): string {
  switch (p.kind) {
    case "R":
      return `R ${R(p.R)}`;
    case "L":
      return `L ${L(p)}`;
    case "C":
      return `C ${C(p.C)}`;
    case "RC":
      return `R ${R(p.R)} + C ${C(p.C)}`;
    case "RCp":
      return `R ${R(p.R)} ∥ C ${C(p.C)}`;
    case "RLC":
      return `R ${R(p.R)} + L ${L(p)} + C ${C(p.C)}`;
    case "RLCp":
      return [p.R ? `R ${R(p.R)}` : null, `L ${L(p)}`, (p.C ?? 0) > 0.001 ? `C ${C(p.C)}` : null].filter(Boolean).join(" ∥ ");
  }
}

/** Why a design can't be opened, in words. */
export function refusalText(r: XsimRefusal): string {
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : (xs[0] ?? ""));
  switch (r.reason) {
    case "subckt":
      return "This design uses XSim sub-circuits, which can't be opened here.";
    case "no-drivers":
      return "No driver in this design is wired to the amplifier.";
    case "one-way":
      return "This design has one driver: nothing to cross over. Open its FRD and ZMA files on their own instead.";
    case "shared":
      return `${list(r.refs)} ${r.refs.length > 1 ? "are" : "is"} shared by the ${list(r.drivers.map((d) => d.toLowerCase()))}. Here each way has its own parts, from the amplifier to its driver.`;
    case "bank":
      return r.why === "files"
        ? `${list(r.drivers)} are wired together but use different response files. Here a way's drivers are the same driver.`
        : `${list(r.drivers)} are wired in series-parallel. Here a way's drivers are all in parallel or all in series.`;
    case "not-ladder":
      return `${list(r.refs)} ${r.refs.length > 1 ? "are" : "is"} joined in a shape the parts list can't hold. Each step there is one part in line or across, a Zobel, a trap or a notch.`;
    case "too-big":
      return r.what === "parts" ? `A way has ${r.count} parts; a way here holds up to 12.` : `This design has ${r.count} ways; a speaker here has up to 5.`;
  }
}

