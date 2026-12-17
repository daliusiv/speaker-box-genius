import { test } from "node:test";
import assert from "node:assert/strict";
import { fromHornresp, mechanicalFromTs, toHornresp, tsFromMechanical } from "../src/hornresp.ts";
import { DEFAULT_STATE, newDesign, type LineDesign } from "../src/state.ts";
import { driverInputOf, lineInputOf, lineLength, runDesigns, solveDriver } from "../src/sim.ts";

const s = DEFAULT_STATE;
const driver = driverInputOf(s, solveDriver(s));
const base = newDesign("line", s.designs) as LineDesign;
const close = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

test("driver: T/S → Hornresp's mechanical parameters → T/S", () => {
  const back = tsFromMechanical(mechanicalFromTs(driver));
  for (const k of ["fs", "qms", "qes", "vas_l", "re", "sd_cm2"] as const) assert.ok(close(back[k]!, driver[k], 0.001), `${k}: ${back[k]} vs ${driver[k]}`);
});

function roundTrip(d: LineDesign) {
  const out = toHornresp(d, driver, { eg: 2.83, drivers: 1, name: d.name });
  assert.ok(typeof out !== "string", out as string);
  const back = fromHornresp(out.text, base);
  assert.ok(typeof back !== "string", back as string);
  return { out, back };
}

test("offset-driver line: exported and read back", () => {
  const d: LineDesign = {
    ...base,
    closedArea_cm2: 300,
    driverAt_cm: 40,
    sections: [
      { length_cm: 100, endArea_cm2: 220, taper: "linear", fill_kgm3: 8 },
      { length_cm: 80, endArea_cm2: 150, taper: "conical", fill_kgm3: 0 },
    ],
  };
  const { out, back } = roundTrip(d);
  assert.match(out.text, /^ID = /);
  assert.match(out.text, /OD = 1/);
  assert.match(out.text, /\|HORN PARAMETER VALUES:/);
  assert.equal(back.design.end, "open");
  assert.equal(back.design.driverAt_cm, 40);
  assert.ok(close(back.design.closedArea_cm2!, 300));
  // The driver splits section 1: three sections, same total length and mouth.
  assert.equal(back.design.sections!.length, 3);
  assert.ok(close(lineLength({ ...base, ...back.design } as LineDesign), 180));
  assert.ok(close(back.design.sections!.at(-1)!.endArea_cm2, 150));
  assert.equal(back.design.sections![2]!.taper, "conical");
  assert.ok(close(back.design.sections![0]!.fill_kgm3, 8, 0.02), `${back.design.sections![0]!.fill_kgm3}`);
  assert.ok(back.driver && close(back.driver.ts.fs!, driver.fs, 0.01));
});

test("TL with the driver at the closed end: Hornresp's 0.01 cm first segment", () => {
  const { out, back } = roundTrip({ ...base, driverAt_cm: 0 });
  assert.match(out.text, /Par = 0\.01/);
  assert.equal(back.design.driverAt_cm, 0);
  assert.equal(back.design.sections!.length, 2);
  assert.ok(close(back.design.closedArea_cm2!, base.closedArea_cm2));
});

test("MLTL: the port is a step and a narrow segment, read back as a port", () => {
  const d: LineDesign = {
    ...base,
    end: "port",
    closedArea_cm2: 200,
    driverAt_cm: 30,
    sections: [
      { length_cm: 30, endArea_cm2: 200, taper: "linear", fill_kgm3: 8 },
      { length_cm: 90, endArea_cm2: 200, taper: "linear", fill_kgm3: 0 },
    ],
    portDiameter_cm: 6,
    portLength_cm: 12,
    portFlare_cm: 0,
  };
  const { back } = roundTrip(d);
  assert.equal(back.design.end, "port");
  assert.ok(close(back.design.portDiameter_cm!, 6, 0.02));
  assert.ok(close(back.design.portLength_cm!, 12, 0.02));
  assert.equal(back.design.sections!.length, 2);
});

test("tapped horn and front-loaded horn", () => {
  // The tap where the last section starts (Hornresp takes the front tap where its last segment starts).
  const th = roundTrip({ ...base, end: "tapped", driverAt_cm: 0, tapAt_cm: 120 });
  assert.match(th.out.text, /TH = 1/);
  assert.equal(th.back.design.end, "tapped");
  assert.equal(th.back.design.driverAt_cm, 0);
  assert.ok(close(th.back.design.tapAt_cm!, 120));
  // Inside a single-section horn: split there, still one segment after the tap.
  const one = roundTrip({ ...base, end: "tapped", driverAt_cm: 20, tapAt_cm: 90, sections: [{ length_cm: 200, endArea_cm2: 300, taper: "linear", fill_kgm3: 0 }] });
  assert.ok(close(one.back.design.tapAt_cm!, 90));
  const horn = roundTrip({
    ...base,
    end: "horn",
    closedArea_cm2: 150,
    sections: [{ length_cm: 250, endArea_cm2: 6000, taper: "exponential", fill_kgm3: 0 }],
    rearChamber_l: 30,
    throatChamber_l: 3,
  });
  assert.match(horn.out.text, /Nd = 1/);
  assert.match(horn.out.text, /Exp = 250\.00/);
  assert.equal(horn.back.design.end, "horn");
  assert.equal(horn.back.design.rearChamber_l, 30);
  assert.equal(horn.back.design.throatChamber_l, 3);
  assert.equal(horn.back.design.sections![0]!.taper, "exponential");
});

test("the mouth's extra distance is Hornresp's Acoustic Path Length, both ways", () => {
  const d = { ...base, end: "open", mouth: "custom", mouthDistance_cm: 50 } as LineDesign;
  const out = toHornresp(d, driver, { eg: 2.83, drivers: 1, name: "path" });
  if (typeof out === "string") assert.fail(out);
  assert.match(out.text, /Acoustic Path Length = 50\.0/);
  const back = fromHornresp(out.text, base);
  if (typeof back === "string") assert.fail(back);
  assert.equal(back.design.mouth, "custom");
  assert.equal(back.design.mouthDistance_cm, 50);
  const plain = toHornresp({ ...base, mouth: "front" } as LineDesign, driver, { eg: 2.83, drivers: 1, name: "x" });
  if (typeof plain === "string") assert.fail(plain);
  assert.match(plain.text, /Acoustic Path Length = 0\.0/);
  const r = fromHornresp(plain.text, base);
  if (typeof r === "string") assert.fail(r);
  assert.equal(r.design.mouth, base.mouth);
});

test("too many segments for Hornresp: says so", () => {
  const d: LineDesign = {
    ...base,
    driverAt_cm: 25,
    sections: [
      { length_cm: 50, endArea_cm2: 200, taper: "linear", fill_kgm3: 8 },
      { length_cm: 50, endArea_cm2: 180, taper: "linear", fill_kgm3: 4 },
      { length_cm: 50, endArea_cm2: 160, taper: "linear", fill_kgm3: 0 },
      { length_cm: 50, endArea_cm2: 140, taper: "linear", fill_kgm3: 0 },
    ],
  };
  const out = toHornresp(d, driver, { eg: 2.83, drivers: 1, name: "x" });
  assert.equal(typeof out, "string");
  assert.match(out as string, /at most 4 segments/);
});

test("a record pasted on one line from a forum post (comma decimals)", () => {
  const forum =
    "Record imported: ID=BOXPLAN Ang=2.0 x Pi Eg=15 Rg=0,1 Fta=0 S1=626,9 S2=526,9 Par=44,9 F12=0 S2=526,9 S3=460,7 Par=29,9 F23=0 S3=460,7 S4=352 Par=49,1 F34=0 S4=352 S5=352 Par=32,3 F45=0 Sd=550 Bl=25,15 Cms=0,000151 Rms=4,96 Mmd=59,68 Le=0,75 Re=5,1 OD=1 Vrc=0 Lrc=0 Ap1=0 Lp=0 Vtc=0 Atc=0 Pmax=700 Xmax=7,5";
  const r = fromHornresp(forum, base);
  assert.ok(typeof r !== "string", r as string);
  assert.equal(r.design.driverAt_cm, 44.9);
  assert.equal(r.design.closedArea_cm2, 626.9);
  // Its uniform 352 cm² tail stays a section (no step down to it): the same simulation.
  assert.equal(r.design.end, "open");
  assert.equal(r.design.sections!.length, 4);
  assert.ok(close(r.design.sections!.at(-1)!.length_cm, 32.3));
  assert.ok(r.driver);
  assert.ok(r.driver.ts.fs! > 20 && r.driver.ts.fs! < 60, `fs ${r.driver.ts.fs}`);
  assert.equal(r.driver.xmax_mm, 7.5);
});

test("the INI-style form: L12 = 40.90, PAR", () => {
  const rec = "[Alignment]\nType=OD\nS1=210.00\nS2=210.00\nL12=40.90, PAR\nS3=150.00\nL23=120.00, CON\nSd=130 ; cone\n";
  const r = fromHornresp(rec, base);
  assert.ok(typeof r !== "string", r as string);
  assert.equal(r.design.end, "open");
  assert.equal(r.design.driverAt_cm, 40.9);
  assert.equal(r.design.sections!.length, 2);
  assert.equal(r.design.sections![1]!.taper, "conical");
});

// A record exported by Hornresp 55.30 itself (its default horn), 4 Nov 2026.
import { readFileSync } from "node:fs";
const HR = readFileSync(new URL("./fixtures/hornresp-55.30-default.txt", import.meta.url), "latin1");
/** Each line as its key (or heading, or blank): the layout Hornresp checks on import. */
const skeleton = (t: string) => t.split(/\r\n/).map((l) => l.replace(/ = .*$/, " ="));

test("export: the exact layout of a Hornresp 55.30 record, CRLF line endings", () => {
  // Hornresp's default horn and driver, rebuilt here.
  const ts = tsFromMechanical({ sd_cm2: 350, bl: 18, cms: 4e-4, rms: 4, mmd_g: 20, re: 6 });
  const drv = { ...(ts as Required<typeof ts>), le_mh: 1 };
  const d: LineDesign = {
    ...base,
    end: "horn",
    closedArea_cm2: 80,
    sections: [
      { length_cm: 60, endArea_cm2: 350, taper: "conical", fill_kgm3: 0 },
      { length_cm: 75, endArea_cm2: 2400, taper: "exponential", fill_kgm3: 0 },
    ],
    rearChamber_l: 14,
    throatChamber_l: 0.9,
  };
  const out = toHornresp(d, drv as never, { eg: 2.83, drivers: 1, name: "x", pmax: 100, xmax_mm: 5 });
  assert.ok(typeof out !== "string", out as string);
  assert.deepEqual(skeleton(out.text), skeleton(HR));
  assert.ok(out.text.endsWith("\r\n") && !/[^\r]\n/.test(out.text));
  // Same values as Hornresp's own record where the designs agree.
  const val = (t: string, k: string, n = 0) => [...t.matchAll(new RegExp(`^${k.replace(/[\\()']/g, "\\$&")} = (.*)$`, "gm"))][n]?.[1]?.trim();
  for (const [k, n] of [["S1", 0], ["S2", 0], ["Con", 0], ["S3", 0], ["Exp", 0], ["F23", 0], ["Sd", 0], ["Bl", 0], ["Cms", 0], ["Rms", 0], ["Mmd", 0], ["Re", 0], ["Nd", 0], ["Vrc", 0], ["Vtc", 0], ["Atc", 0]] as const)
    assert.equal(val(out.text, k, n), val(HR, k, n), k);
  // Hornresp drops the rear chamber when Lrc = 0, so a front horn's record must carry a depth.
  assert.ok(Number(val(out.text, "Lrc")) > 0, "Lrc");
});

test("import: Hornresp's own default record", () => {
  const r = fromHornresp(HR, base);
  assert.ok(typeof r !== "string", r as string);
  assert.equal(r.design.end, "horn");
  assert.equal(r.design.closedArea_cm2, 80);
  assert.deepEqual(r.design.sections!.map((x) => [x.length_cm, x.endArea_cm2, x.taper]), [[60, 350, "conical"], [75, 2400, "exponential"]]);
  assert.equal(r.design.rearChamber_l, 14);
  assert.equal(r.design.throatChamber_l, 0.9);
  assert.ok(r.warnings.some((w) => /0\.5 x Pi/.test(w)));
  assert.ok(r.warnings.some((w) => /Lrc/.test(w)));
  assert.ok(r.driver && Math.abs(r.driver.ts.sd_cm2! - 350) < 1e-9 && r.driver.le_mh === 1);
});

test("several drivers: written with their wiring (2P / 2S), which is how Hornresp counts them, and read back", () => {
  const d: LineDesign = { ...base, driverAt_cm: 30 };
  for (const wiring of ["parallel", "series"] as const) {
    const out = toHornresp(d, driver, { eg: 2.83, drivers: 2, wiring, name: "x" });
    assert.ok(typeof out !== "string");
    assert.match(out.text, wiring === "parallel" ? /OD = 2P/ : /OD = 2S/);
    const back = fromHornresp(out.text, base);
    assert.ok(typeof back !== "string");
    assert.deepEqual(back.drivers, { count: 2, wiring });
  }
  // A bare count is one driver to Hornresp: left alone, with a note.
  const one = toHornresp(d, driver, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof one !== "string");
  const bare = fromHornresp(one.text.replace("OD = 1", "OD = 2"), base);
  assert.ok(typeof bare !== "string");
  assert.equal(bare.drivers, undefined);
  assert.ok(bare.warnings.some((w) => /without P or S/.test(w)));
});

test("semi-inductance coil: written into Hornresp's semi-inductance fields and read back", () => {
  const semi = { leb_mh: 0.3, le_mh: 1, ke: 0.05, rss_ohm: 30 };
  const out = toHornresp(base, { ...driver, semi }, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof out !== "string");
  assert.match(out.text, /Leb = 0\.30/);
  assert.match(out.text, /Rss = 30\.00/);
  // Switched on in the record itself: Hornresp imports it with the model on.
  assert.match(out.text, /Semi-Inductance Model Flag = 1/);
  assert.ok(!out.warnings.some((w) => /double-click Le/.test(w)));
  const back = fromHornresp(out.text, base);
  assert.ok(typeof back !== "string");
  assert.deepEqual(back.driver?.semi, semi);
  // Its own Re' (Hornresp's), when it differs from Re, goes out and comes back.
  const own = toHornresp(base, { ...driver, semi: { ...semi, re_ohm: 6.5 } }, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof own !== "string");
  assert.match(own.text, /Re' = 6\.50/);
  const ownBack = fromHornresp(own.text, base);
  assert.ok(typeof ownBack !== "string");
  assert.equal(ownBack.driver?.semi?.re_ohm, 6.5);
  // Without it, the fields stay zero and nothing is read back.
  const plain = toHornresp(base, driver, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof plain !== "string");
  const none = fromHornresp(plain.text, base);
  assert.ok(typeof none !== "string");
  assert.equal(none.driver?.semi, undefined);
  // Values present but the model switched off: Hornresp ignores them, so does the import.
  const off = fromHornresp(out.text.replace("Semi-Inductance Model Flag = 1", "Semi-Inductance Model Flag = 0"), base);
  assert.ok(typeof off !== "string");
  assert.equal(off.driver?.semi, undefined);
  assert.ok(off.warnings.some((w) => /switched off/.test(w)));
  // No flag lines at all (an older record or a paste): read as before.
  const noFlags = fromHornresp(out.text.replace(/Semi-Inductance Model Flag = 1\r?\n/, ""), base);
  assert.ok(typeof noFlags !== "string");
  assert.deepEqual(noFlags.driver?.semi, semi);
});

test("frequency-dependent damping: written into Hornresp's FDD fields (Ams in m/N) and read back", () => {
  const fdd = { rms: 2, ams_mm_per_n: 0.3 };
  const out = toHornresp(base, { ...driver, fdd }, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof out !== "string");
  assert.match(out.text, /Ams = 3\.00E-04/);
  assert.match(out.text, /Damping Model Flag = 1/);
  assert.ok(!out.warnings.some((w) => /Cms label/.test(w)));
  const off = fromHornresp(out.text.replace("Damping Model Flag = 1", "Damping Model Flag = 0"), base);
  assert.ok(typeof off !== "string");
  assert.equal(off.driver?.fdd, undefined);
  const back = fromHornresp(out.text, base);
  assert.ok(typeof back !== "string");
  assert.deepEqual(back.driver?.fdd, fdd);
  // Without it the FDD fields stay zero and nothing is read back.
  const plain = toHornresp(base, driver, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof plain !== "string");
  const none = fromHornresp(plain.text, base);
  assert.ok(typeof none !== "string");
  assert.equal(none.driver?.fdd, undefined);
});

test("the amplifier's resistance is written as Rg and read back; other drive settings come as Hornresp steps", () => {
  const sim = {
    rg: 0.5,
    highPass: { type: "butterworth" as const, order: 2, freq: 25 },
    eq: [
      { type: "peak" as const, freq: 40, gain_db: -6, q: 2 },
      { type: "highshelf" as const, freq: 150, gain_db: -6, q: 0.71 },
      { type: "linkwitz" as const, f0: 40, q0: 0.7, fp: 25, qp: 0.7 },
    ],
    passive: { branches: [{ l_mH: 2, r: 0.3 }, { c_uF: 200 }, {}, { r: 6, c_uF: 10, join: "parallel" as const }] },
    coilTemp_C: 120,
    air: { rho: 1.2, c: 343 } as never,
  };
  const out = toHornresp(base, driver, { eg: 2.83, drivers: 1, name: "x", sim });
  assert.ok(typeof out !== "string");
  assert.match(out.text, /\r\nRg = 0\.50\r\n/);
  const w = out.warnings.join("\n");
  assert.match(w, /Active, high pass 25 Hz, Butterworth order 2/);
  assert.match(w, /Peak EQ 40 Hz, Q 2, -6 dB; High Shelf 150 Hz, Q 0\.71, -6 dB/);
  assert.match(w, /Linkwitz Transform has no Hornresp equivalent/);
  assert.match(w, /Passive, .*1: R 0\.3 Ω, L 2 mH; 2: C 200 µF; 4: R 6 Ω, C 10 µF \(parallel\)/);
  assert.match(w, /Power Compression at 120 °C/);
  assert.match(w, /Hornresp defaults/);
  const back = fromHornresp(out.text, base);
  assert.ok(typeof back !== "string");
  assert.equal(back.rg, 0.5);
  // Nothing set: Rg 0, no notes, nothing read back.
  const plain = toHornresp(base, driver, { eg: 2.83, drivers: 1, name: "x", sim: { air: { rho: 1.205, c: 344 } as never } });
  assert.ok(typeof plain !== "string");
  assert.match(plain.text, /\r\nRg = 0\.00\r\n/);
  const noSim = toHornresp(base, driver, { eg: 2.83, drivers: 1, name: "x" });
  assert.ok(typeof noSim !== "string");
  assert.deepEqual(plain.warnings, noSim.warnings, "no extra notes");
  const plainBack = fromHornresp(plain.text, base);
  assert.ok(typeof plainBack !== "string" && plainBack.rg === undefined);
});

test("tapped horn with four segments: the front tap is where the last segment starts (Hornresp 60.70, case 27)", () => {
  const text = readFileSync(new URL("../../../docs/hornresp-validation/records/27-sub-tapped-2seg.txt", import.meta.url), "latin1");
  const r = fromHornresp(text, base);
  assert.ok(typeof r !== "string");
  assert.equal(r.design.driverAt_cm, 30);
  assert.equal(r.design.tapAt_cm, 170);
  // A tap with two sections after it can't be written as Hornresp reads it.
  const d = { ...base, end: "tapped" as const, closedArea_cm2: 400, driverAt_cm: 30, tapAt_cm: 120, sections: [{ length_cm: 150, endArea_cm2: 900, taper: "linear" as const, fill_kgm3: 0 }, { length_cm: 150, endArea_cm2: 2500, taper: "exponential" as const, fill_kgm3: 0 }] };
  const out = toHornresp(d, driver, { eg: 2.83, drivers: 1, name: "x" });
  assert.equal(typeof out, "string");
  assert.match(out as string, /last segment/);
});

test("Mmd typed in the T/S editor follows Hornresp's definition (DSA215-8 record)", async () => {
  const { solveTs } = await import("@sbg/engine");
  // docs/hornresp-validation/records/N1-sealed-full-space.txt: the driver as Hornresp reads it.
  const m = { sd_cm2: 211.2, bl: 10.65, cms: 5.91e-4, rms: 4.11, mmd_g: 31.43, re: 5.9 };
  const fromHornresp = tsFromMechanical(m);
  const typed = solveTs({ sd_cm2: m.sd_cm2, bl: m.bl, cms_mm_per_n: m.cms * 1000, rms: m.rms, mmd_g: m.mmd_g, re: m.re });
  assert.deepEqual(typed.missing, []);
  for (const k of ["fs", "qms", "qes", "vas_l"] as const) {
    const a = typed.values[k]!;
    const b = fromHornresp[k]!;
    assert.ok(Math.abs(a - b) / b < 1e-9, `${k}: typed Mmd ${a} vs Hornresp ${b}`);
  }
  // And back: the solver's Mmd is the Mmd the Hornresp export writes.
  const back = mechanicalFromTs({ ...typed.values } as Parameters<typeof mechanicalFromTs>[0]);
  assert.ok(Math.abs(back.mmd_g - typed.values.mmd_g!) < 1e-9, `Mmd ${back.mmd_g} vs ${typed.values.mmd_g}`);
});

test("tapped horn: a tap typed past the mouth or before the driver is held inside the horn, so the box stays on the charts (#1229)", () => {
  const L = lineLength(base);
  for (const [driverAt_cm, tapAt_cm] of [[20, L + 50], [20, 5], [L + 10, L + 50], [0, 0]] as const) {
    const d: LineDesign = { ...base, end: "tapped", driverAt_cm, tapAt_cm };
    const line = lineInputOf(d);
    assert.ok(line.tap_cm! > line.driverAt_cm && line.tap_cm! < L, `driver ${driverAt_cm}, tap ${tapAt_cm}: ${line.driverAt_cm} / ${line.tap_cm} of ${L}`);
    const run = runDesigns({ ...s, designs: [d] }, solveDriver(s));
    assert.equal(run.length, 1, `driver ${driverAt_cm}, tap ${tapAt_cm}: the box is simulated`);
  }
  // A tap already inside is left alone.
  assert.equal(lineInputOf({ ...base, end: "tapped", driverAt_cm: 20, tapAt_cm: 90 }).tap_cm, 90);
});
