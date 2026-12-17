/**
 * Traced datasheet curves from the database (#1085): picking a driver gives its way the response,
 * impedance and off-axis curves traced from the maker's datasheet, with no file to download.
 *
 * The curves live in db/curves/<id>.<hash>.json (packages/db-tools/src/bundleData.ts). A way that
 * got them keeps `source.db` = "<id>#<hash>", and each curve is a speaker file whose `db` names it,
 * so links carry the reference only and fetch the curve on open (a retrace keeps the old hash's file).
 * Pure: the app does the fetching (library.ts loadCurves) and the state changes come from here.
 */
import { canonical, setWayXo, viewOf, wayHasBox, type OffAxisSource, type SpeakerFile, type WaySource } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { packCurve, unpackCurve } from "./curveCodec.ts";

/** What db/curves/<id>.<hash>.json holds. */
export interface CurvesFile {
  url: string;
  page: number;
  measured_on?: "half-space" | "iec-baffle" | "test-box";
  ref?: string;
  frd?: string;
  zma?: string;
  off?: { deg: number; plane: "hor" | "ver"; frd: string }[];
}

/**
 * The curves as the app plays them, at 2.83 V / 1 m (#1315). A response traced off a chart drawn at
 * 1 W / 1 m (`ref` "1W/1m") is moved by 10·log10(8 / nominal ohms) dB: +3 dB for a 4 Ω driver
 * (1 W is 2 V), -3 dB for 16 Ω, nothing for 8 Ω or when the impedance isn't known. Impedance is left as it is.
 */
export function at283V(file: CurvesFile, ohms: number | undefined): CurvesFile {
  if (file.ref !== "1W/1m" || !(ohms! > 0) || ohms === 8) return file;
  const db = 10 * Math.log10(8 / ohms!);
  const shift = (packed: string) => {
    const { curve } = unpackCurve(packed);
    return packCurve({ ...curve, v: curve.v.map((x) => x + db) }, "spl");
  };
  return {
    ...file,
    ref: "2.83V/1m",
    ...(file.frd ? { frd: shift(file.frd) } : {}),
    ...(file.off ? { off: file.off.map((o) => ({ ...o, frd: shift(o.frd) })) } : {}),
  };
}

/** The index's note of a driver's curves. */
export interface CurvesNote {
  hash: string;
  has: string[];
}

export const curvesKey = (id: string, hash: string) => `${id}#${hash}`;

/** A file id (16 hex, like the app's other files) for one database curve: FNV-1a 64 of its reference. */
export function dbFileId(ref: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < ref.length; i++) {
    h ^= BigInt(ref.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/** The driver's file name for a traced curve: "<model> traced.frd" (the app marks *traced.* files approximate). */
const nameOf = (model: string, part: string) => `${model} traced${part === "zma" ? ".zma" : part === "frd" ? ".frd" : ` ${part.split("/").slice(1).join(" ")}°.frd`}`;

/**
 * The speaker's files of the user's own (any without `db`): only these can be missing from this
 * browser's file store. A database curve's packed copy is the original, so it is never "lost".
 */
export function userFileIds(files: Record<string, SpeakerFile> | undefined): string[] {
  return Object.entries(files ?? {})
    .filter(([, f]) => !f.db)
    .map(([id]) => id);
}

/** The way's files that came from the database. */
export function dbFilesOf(s: AppState, src: WaySource): string[] {
  const files = canonical(s).speaker.files ?? {};
  return [src.frd, src.zma, ...(src.offAxis?.files.map((f) => f.id) ?? [])].filter((id): id is string => !!id && !!files[id]?.db);
}

/** True when the way's response data is the database's curves (all its files came from there). */
export function usesDbCurves(s: AppState, src: WaySource): boolean {
  const files = canonical(s).speaker.files ?? {};
  const ids = [src.frd, src.zma, ...(src.offAxis?.files.map((f) => f.id) ?? [])].filter((id): id is string => !!id);
  return ids.length > 0 && ids.every((id) => !!files[id]?.db);
}

/**
 * Should way i get its driver's curves now? Yes when the driver has curves, the way hasn't had this
 * driver's curves before (`source.db`), and it has no files of the user's own: those are never replaced.
 */
export function wantsDbCurves(s: AppState, i: number, driverId: string | undefined, note: CurvesNote | undefined): boolean {
  const c = canonical(s);
  const w = c.speaker.ways[i];
  if (!w || !driverId || !note) return false;
  if (w.source.db?.startsWith(`${driverId}#`)) return false;
  const files = c.speaker.files ?? {};
  const own = [w.source.frd, w.source.zma, ...(w.source.offAxis?.files.map((f) => f.id) ?? [])].some((id) => id && !files[id]?.db);
  return !own;
}

/**
 * Way i with the driver's traced curves as its response data: a way with a box keeps its simulation
 * and takes the traced response above the splice; a way without one plays the traced response and
 * impedance. Traced off-axis angles become the maker's-angles source. Earlier database files of the
 * way are dropped; the user's own are left alone (the caller checks wantsDbCurves first).
 */
export function withDbCurves(s0: AppState, i: number, driverId: string, model: string, hash: string, file: CurvesFile): AppState {
  const s = canonical(s0);
  const w = s.speaker.ways[i];
  if (!w) return s;
  const key = curvesKey(driverId, hash);
  const files: Record<string, SpeakerFile> = { ...(s.speaker.files ?? {}) };
  // The way's earlier database curves go, unless another way still plays them (the same driver twice).
  const others = new Set(s.speaker.ways.flatMap((x, j) => (j === i ? [] : [x.source.frd, x.source.zma, ...(x.source.offAxis?.files.map((f) => f.id) ?? [])])));
  for (const [id, f] of Object.entries(files)) if (f.db && w.source.db && f.db.startsWith(`${w.source.db}/`) && !others.has(id)) delete files[id];
  for (const id of dbFilesOf(s, w.source)) if (!others.has(id)) delete files[id];
  const add = (part: string, packed: string, kind: "frd" | "zma") => {
    const ref = `${key}/${part}`;
    const id = dbFileId(ref);
    files[id] = { name: nameOf(model, part), kind, packed, db: ref };
    return id;
  };
  const boxed = wayHasBox(viewOf(s, i));
  const frd = file.frd ? add("frd", file.frd, "frd") : null;
  // A boxed way's impedance comes from its box simulation.
  const zma = file.zma && !boxed ? add("zma", file.zma, "zma") : null;
  const measuredOn: WaySource["measuredOn"] = file.measured_on === "iec-baffle" ? "iec" : "half";
  const off: OffAxisSource | undefined =
    frd && file.off?.length
      ? { kind: "maker", files: file.off.map((o) => ({ id: add(`off/${o.plane}/${o.deg}`, o.frd, "frd"), plane: o.plane, deg: o.deg })), mirror: true, measuredOn: "half" }
      : undefined;
  const source: WaySource = {
    kind: boxed || !frd ? "sim" : "datasheet",
    splice_hz: w.source.splice_hz,
    frd,
    zma,
    measuredOn,
    phase: "minimum",
    ...(off ? { offAxis: off } : {}),
    db: key,
  };
  return setWayXo({ ...s, speaker: { ...s.speaker, files } }, i, { source });
}

/** Database files a link named but whose curves haven't been fetched yet: driver id → hash. */
export function pendingCurves(s: AppState): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of Object.values(canonical(s).speaker.files ?? {})) {
    if (!f.db || f.packed) continue;
    const m = /^(.+)#([0-9a-f]{12})\//.exec(f.db);
    if (m) out.set(m[1]!, m[2]!);
  }
  return out;
}

/** The speaker with the fetched curves filled into the files that name them. */
export function fillCurves(s0: AppState, driverId: string, hash: string, file: CurvesFile): AppState {
  const s = canonical(s0);
  const key = curvesKey(driverId, hash);
  const files = { ...(s.speaker.files ?? {}) };
  let changed = false;
  for (const [id, f] of Object.entries(files)) {
    if (!f.db?.startsWith(`${key}/`) || f.packed) continue;
    const part = f.db.slice(key.length + 1);
    const packed = part === "frd" ? file.frd : part === "zma" ? file.zma : file.off?.find((o) => `off/${o.plane}/${o.deg}` === part)?.frd;
    if (!packed) continue;
    files[id] = { ...f, packed };
    changed = true;
  }
  return changed ? { ...s, speaker: { ...s.speaker, files } } : s;
}

/** Ways whose database curves have a newer trace: way index → the new hash. */
export function outdatedCurves(s: AppState, noteOf: (id: string) => CurvesNote | undefined): Map<number, string> {
  const out = new Map<number, string>();
  canonical(s).speaker.ways.forEach((w, i) => {
    const m = w.source.db ? /^(.+)#([0-9a-f]{12})$/.exec(w.source.db) : null;
    if (!m || !usesDbCurves(s, w.source)) return;
    const note = noteOf(m[1]!);
    if (note && note.hash !== m[2]) out.set(i, note.hash);
  });
  return out;
}
