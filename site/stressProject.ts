/**
 * The stress-test project at /test/project/: one address to open on any device to see how the app
 * copes with a full project. A 3-way whose woofer has every box type on at once (the most boxes a way
 * can have), a comparison driver and four measured overlays, input EQ and filters, the settings that
 * simulate more (pipe ports, port compression, a heated coil), datasheet curves with off-axis angles
 * on every way, and a crossover with its optional parts. Built from the database with each site
 * build, so it always opens in the current version of the app. The page isn't in the sitemap or any menu.
 */
import { readFileSync } from "node:fs";
import { curvesFile, tracedHash } from "../packages/db-tools/src/tracedHash.ts";
import { unpackCurve } from "../packages/web/src/curveCodec.ts";
import { withDriver } from "../packages/web/src/assistant.ts";
import { cabinetStep, fitFrontForWays } from "../packages/web/src/cabinet.ts";
import { at283V, withDbCurves } from "../packages/web/src/dbCurves.ts";
import { rememberMechanics } from "../packages/web/src/driverMechanics.ts";
import { driverFromRecord } from "../packages/web/src/library.ts";
import { newWayFields } from "../packages/web/src/newWayFields.ts";
import { sizeAllForDriver } from "../packages/web/src/presets.ts";
import { addWay, canonical, setWaysXo, viewOf, type WayRole } from "../packages/web/src/speaker.ts";
import { simulateSpeaker } from "../packages/web/src/speakerSim.ts";
import { levelPatches, plainStart, startPatches } from "../packages/web/src/startingPoint.ts";
import { asCompare, DEFAULT_STATE, encodeStateShort, newDesign, type AppState, type DesignState, type MeasuredCurve } from "../packages/web/src/state.ts";
import { prParams } from "./examples.ts";

export const STRESS_PATH = "/test/project/";

/** Every way's driver has traced datasheet curves (response, impedance, off-axis). */
export const STRESS = {
  woofer: "sb-acoustics/sb23nrxs45-8",
  mid: "sb-acoustics/sb12mnrx2-25-4",
  tweeter: "dayton-audio/rst28f-4",
  compare: "dayton-audio/rs225-8",
  prs: ["dayton-audio/dsa270-pr", "dayton-audio/ds270-pr"],
} as const;

function load(id: string) {
  const rec = JSON.parse(readFileSync(new URL(`../drivers/${id}.json`, import.meta.url), "utf8"));
  // The app loads a driver's sizes before it sizes the cabinet (App: mechanicsNow).
  rememberMechanics(id, { ...(rec.physical ? { physical: rec.physical } : {}), ...(rec.form ? { form: rec.form } : {}) });
  return { rec, driver: driverFromRecord(id, rec) };
}

/** The boxes given, with sizes for this driver where its presets have one. */
const sized = (s: AppState, designs: DesignState[]) => sizeAllForDriver({ ...s, designs }).state.designs;

/** Every box type, up to a way's most boxes (MAX_DESIGNS): the seven kinds and a 6th-order bandpass. */
function everyBox(s: AppState): DesignState[] {
  const out: DesignState[] = [];
  const add = <K extends DesignState["kind"]>(kind: K, patch: Partial<Extract<DesignState, { kind: K }>> = {}) => out.push({ ...newDesign(kind, out), ...patch } as DesignState);
  const [pr, pr2] = STRESS.prs.map((id) => ({ id, name: `Dayton Audio ${id.split("/")[1]!.toUpperCase()}`, params: prParams(id) }));
  // The box in the speaker first: two ports, lined.
  add("vented", { count: 2, stuffing: { mode: "lined", gL: 0, gain_pct: 0, qa: 50 } });
  add("sealed", { stuffing: { mode: "fill", gL: 12, gain_pct: 0, qa: 100 } });
  add("pr", { prName: pr!.name, prId: pr!.id, params: pr!.params, count: 1, addedMass_g: 60 });
  add("bandpass", { order: "4" });
  add("bandpass", { order: "6p", name: "Bandpass, 6th order" });
  add("line");
  add("ib");
  add("ob", { frame: "h" });
  return sized(s, out).map((d) =>
    // Two models of passive radiator in one box, added after the box is sized.
    d.kind === "pr" ? { ...d, extra: [{ prName: pr2!.name, prId: pr2!.id, count: 1, addedMass_g: 60, params: pr2!.params }] } : d,
  );
}

/** Made-up overlays as dense as an imported file (1/24 octave, 10 Hz to 20 kHz): two responses, two impedances. */
function overlays(matchTo: string): MeasuredCurve[] {
  const f = Array.from({ length: 264 }, (_, i) => Math.round(10 * 2 ** (i / 24) * 10) / 10);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return [0, 1].flatMap((n): MeasuredCurve[] => {
    const f0 = 45 + 10 * n;
    const spl = f.map((x) => r1(86 - 10 * Math.log10(1 + (f0 / x) ** 4) + 1.5 * Math.sin(7 * Math.log2(x) + n)));
    const ohms = f.map((x) => r1(6 + 30 / (1 + 12 * (x / f0 - f0 / x) ** 2) + x / 1500));
    return [
      { id: `m${2 * n + 1}`, name: `Test response ${n + 1}`, kind: "spl", on: true, f, v: spl, offset_db: 0, matchTo },
      { id: `m${2 * n + 2}`, name: `Test impedance ${n + 1}`, kind: "impedance", on: true, f, v: ohms, offset_db: 0, matchTo: "" },
    ];
  });
}

export function stressProject(): AppState {
  const drivers = { woofer: load(STRESS.woofer), mid: load(STRESS.mid), tweeter: load(STRESS.tweeter), compare: load(STRESS.compare) };
  const d = DEFAULT_STATE;
  let s: AppState = {
    ...d,
    power: 40,
    highPass: { on: true, type: "butterworth", order: 4, freq: 22 },
    roomGain: { ...d.roomGain, mode: "room", length_cm: 500, slope: 6, max_db: 10 },
    baffle: { ...d.baffle, on: true },
    eq: [
      { id: "e1", on: true, target: "all", type: "lowshelf", freq: 35, gain_db: 3, q: 0.707 },
      { id: "e2", on: true, target: "all", type: "peak", freq: 60, gain_db: -2, q: 2 },
      { id: "e3", on: true, target: "all", type: "highshelf", freq: 6000, gain_db: -1, q: 0.707 },
    ],
    settings: {
      ...d.settings,
      portModel: "pipe",
      portCompression: true,
      coneLoad: "piston",
      coilMode: "heated",
      thermalLimit: "coil",
      ampWatts: 100,
      airInMaxSpl: true,
      signal: { program: true, crest_dB: 12, target_dB: 95 },
    },
    build: { speakers: 2 },
  };
  s = withDriver(s, drivers.woofer.driver);
  s = { ...s, designs: everyBox(s), compare: asCompare(withDriver(d, drivers.compare.driver)) };
  s = { ...s, measured: overlays(s.designs[0]!.id) };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, inSpeaker: s.designs[0]!.id })) } };
  s = cabinetStep(s);

  const add = (role: WayRole, fields: Parameters<typeof addWay>[2]) => {
    const r = addWay(s, role, fields);
    if (typeof r === "string") throw new Error(`stress project: ${r}`);
    s = cabinetStep(fitFrontForWays(r.state));
  };
  const mid = newWayFields(s, drivers.mid.driver, "sealed", 1);
  // The mid compares boxes too.
  mid.designs = [...mid.designs, ...sized(withDriver(s, drivers.mid.driver), [newDesign("vented", mid.designs)])];
  add("mid", mid);
  add("tweeter", newWayFields(s, drivers.tweeter.driver, "none", 1));

  [drivers.woofer, drivers.mid, drivers.tweeter].forEach(({ rec, driver }, i) => {
    if (!rec.traced) throw new Error(`stress project: ${driver.id} has no traced curves`);
    s = withDbCurves(s, i, driver.id!, rec.model, tracedHash(rec.traced), at283V(curvesFile(rec.traced), rec.nominal_ohms));
  });

  // The starting point with its optional parts (Zobels, baffle step), then Match levels: as System's buttons.
  const file = (id: string) => {
    const f = canonical(s).speaker.files?.[id];
    return f?.packed ? unpackCurve(f.packed).curve : null;
  };
  const simulate = (x: AppState) => simulateSpeaker(x, { file });
  const r = simulate(s);
  s = setWaysXo(s, startPatches(s, r, { ...plainStart(s, r), zobels: true, bsc: true }, simulate));
  return cabinetStep(setWaysXo(s, levelPatches(s, simulate(s))));
}

/**
 * The page: straight on to the app with the project in the address. Its visits are marked as the
 * owner's (`internal=1`, see telemetrySchema.ts), so a stress test never counts in the usage stats
 * (GoatCounter's visit counter doesn't read the mark).
 */
export async function stressPage(state = stressProject()): Promise<string> {
  const to = `/app/?internal=1#${await encodeStateShort(state)}`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="robots" content="noindex" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Speaker Box Genius: test project</title>
    <script>location.replace(${JSON.stringify(to)});</script>
  </head>
  <body>
    <p><a href="${to}">Speaker Box Genius</a></p>
  </body>
</html>
`;
}
