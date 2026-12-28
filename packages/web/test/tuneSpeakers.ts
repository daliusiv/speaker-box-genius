/** Speakers the crossover tuner is judged on, and a judge that doesn't use the tuner's own sums. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cabinetDirectivity, epdr, parseCurve, polarKey, type Complex, type Curve } from "@sbg/engine";
import { TWO_WAY } from "../e2e/surfaces.ts";
import { unpackCurve } from "../src/curveCodec.ts";
import { withDbCurves } from "../src/dbCurves.ts";
import { curvesFor } from "./appMatrix/drivers.ts";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, fitFrontForWays } from "../src/cabinet.ts";
import { parseDxo, xsimWays } from "../src/formats/xsim.ts";
import { xsimSpeaker } from "../src/formats/xsimSpeaker.ts";
import { driverFromRecord } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, setRole, type WayRole } from "../src/speaker.ts";
import { directivityFrom, fieldJob } from "../src/speakerDirectivity.ts";
import { simulateSpeaker, type SpeakerResult } from "../src/speakerSim.ts";
import { decodeStateAny, DEFAULT_STATE, type AppState } from "../src/state.ts";

export interface TuneSpeaker {
  state: AppState;
  file: (id: string) => Curve | null;
}

/** The speaker with its drivers' traced datasheet curves, as the app gives them to its ways when a driver is picked or a link opens. */
function traced(s0: AppState, ids: readonly (string | undefined)[]): TuneSpeaker {
  const state = ids.reduce((s, id, i) => {
    const c = id ? curvesFor(id) : null;
    return c ? withDbCurves(s, i, id!, c.model, c.hash, c.file) : s;
  }, s0);
  const files = state.speaker.files ?? {};
  return { state, file: (id) => (files[id]?.packed ? unpackCurve(files[id]!.packed!).curve : null) };
}

export const fromDb = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));
// Without the datasheet's frame, so the drivers stay where they sat when the tuner's results were recorded (#1975 moved the default places, not the tuner).
const drv = (p: string) => ({ ...fromDb(p), frame_mm: undefined });

/** The e2e fixture: the demo woofer and a tweeter on its datasheet curves. */
export const demoTwoWay = async (): Promise<TuneSpeaker> => traced((await decodeStateAny(TWO_WAY.slice(1)))!, [undefined, "sb-acoustics/sb29rdac-c000-4"]);

function build(first: { role: WayRole; driver: string }, rest: readonly (readonly [WayRole, string, "sealed" | "none"])[], drv: typeof fromDb): TuneSpeaker {
  const d = drv(first.driver);
  const r0 = setRole({ ...withDriver(DEFAULT_STATE, d), ...newWayFields(DEFAULT_STATE, d, "sealed", 1) }, 0, first.role);
  if (typeof r0 === "string") throw new Error(r0);
  let s = cabinetStep(r0);
  for (const [role, p, box] of rest) {
    const r = addWay(s, role, newWayFields(DEFAULT_STATE, drv(p), box, 1));
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(fitFrontForWays(r.state));
  }
  return traced(s, [first.driver, ...rest.map((x) => x[1])]);
}

/** #1973's 2-way: with L-pad off, its first tune ends under the default lowest impedance. */
export const bookshelfTwoWay = (): TuneSpeaker => build({ role: "woofer", driver: "sb-acoustics/sb17nrx2c35-8" }, [["tweeter", "sb-acoustics/sb26adc-c000-4", "none"]], drv);

/** `fromDb`: the drivers where the app puts them now, by their datasheets' frames (#1975). */
export const threeWay = (from: typeof fromDb = drv): TuneSpeaker =>
  build({ role: "woofer", driver: "18-sound/8cx401f" }, [
    ["mid", "purifi/ptt4-0m04-nac-03", "sealed"],
    ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"],
  ], from);

/** #1249's 5-way. */
export const fiveWay = (from: typeof fromDb = drv): TuneSpeaker =>
  build({ role: "subwoofer", driver: "18-sound/8cx401f" }, [
    ["woofer", "sb-acoustics/sb17nrx2c35-8", "sealed"],
    ["mid", "purifi/ptt4-0m04-nac-03", "sealed"],
    ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"],
    ["supertweeter", "sb-acoustics/sb29rdc-c000-4", "none"],
  ], from);

/** A built speaker from its XSim file, with its own crossover and measured responses. */
export async function builtSpeaker(name: "gf3-real-2way-sphere" | "hexacore-real-3way-pr"): Promise<TuneSpeaker> {
  const d = parseDxo(readFileSync(join(import.meta.dirname, "fixtures", `${name}.dxo`), "latin1"));
  const r = xsimWays(d);
  if (!("ways" in r)) throw new Error(JSON.stringify(r));
  const s = await xsimSpeaker(d, r);
  const curves = new Map<string, Curve>();
  for (const w of s.state.speaker.ways) {
    if (w.source.frd && s.texts[w.source.frd]) curves.set(w.source.frd, parseCurve(s.texts[w.source.frd]!, "spl", 10, { phase: true }) as Curve);
    if (w.source.zma && s.texts[w.source.zma]) curves.set(w.source.zma, parseCurve(s.texts[w.source.zma]!, "impedance", 10, { phase: true }) as Curve);
  }
  return { state: s.state, file: (id) => curves.get(id) ?? null };
}

export interface Verdict {
  /** How loud on axis: the mean over the range (dB). */
  level: number;
  /** ± and RMS (dB) over the range. */
  onAxis: [number, number];
  window: [number, number];
  /** RMS of single directions: ±10° and ±20° up and down, 30° and 60° to the side. */
  singles: Record<string, number>;
  /** Directivity index off its smooth trend (dB RMS). */
  spread: number;
  minZ: number;
  minEpdr: number;
}

/** Judges a speaker with the app's own simulation and the Directivity charts' cabinet model, not the tuner's. */
export function judge(sp: TuneSpeaker, state: AppState, [lo, hi]: [number, number], fields: { of?: Complex[][][] }): Verdict {
  const r: SpeakerResult = simulateSpeaker(state, { file: sp.file });
  // A tweeter known by its files only is simulated as 50 cm²: judged as the 1-inch dome it is.
  for (const w of r.ways) if (w.role === "tweeter" && w.sd_cm2 === 50) w.sd_cm2 = 7;
  const job = fieldJob(state, r)!;
  fields.of ??= cabinetDirectivity(job.cab, job.srcs, job.freqs, job.dirs);
  const d = directivityFrom(r, job, fields.of, { s: state, file: sp.file });
  const ks = d.f.flatMap((f, k) => (f >= lo && f <= hi ? [k] : []));
  const stat = (y: ArrayLike<number>): [number, number] => {
    const v = ks.map((k) => y[k]!);
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    return [(Math.max(...v) - Math.min(...v)) / 2, Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length)];
  };
  const singles: Record<string, number> = {};
  for (const [p, deg] of [["ver", 10], ["ver", -10], ["ver", 20], ["ver", -20], ["hor", 30], ["hor", 60]] as const) singles[polarKey(p, deg)] = stat(d.curves[polarKey(p, deg)]!)[1];
  // Off a quadratic in log frequency.
  const x = ks.map((k) => Math.log2(d.f[k]!));
  const y = ks.map((k) => d.spin.soundPowerDI[k]!);
  const m = [0, 1, 2].map((a) => [0, 1, 2].map((b) => x.reduce((s, v) => s + (v - 10) ** (a + b), 0)));
  const v = [0, 1, 2].map((a) => x.reduce((s, q, k) => s + (q - 10) ** a * y[k]!, 0));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const g = m[j]![i]! / m[i]![i]!;
    for (let c = i; c < 3; c++) m[j]![c]! -= g * m[i]![c]!;
    v[j]! -= g * v[i]!;
  }
  const c = [0, 0, 0];
  for (let i = 2; i >= 0; i--) c[i] = (v[i]! - m[i]!.slice(i + 1).reduce((s, q, k) => s + q * c[i + 1 + k]!, 0)) / m[i]![i]!;
  const spread = Math.sqrt(y.reduce((s, q, k) => s + (q - c[0]! - c[1]! * (x[k]! - 10) - c[2]! * (x[k]! - 10) ** 2) ** 2, 0) / y.length);
  const z = r.zin!.filter((_, k) => r.f[k]! >= 20 && r.f[k]! <= 20000);
  const level = ks.reduce((a, k) => a + d.spin.onAxis[k]!, 0) / ks.length;
  return { level, onAxis: stat(d.spin.onAxis), window: stat(d.spin.listeningWindow), singles, spread, minZ: Math.min(...z.map((q) => Math.hypot(q.re, q.im))), minEpdr: Math.min(...z.map((q) => epdr(q))) };
}
