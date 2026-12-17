import { test } from "node:test";
import assert from "node:assert/strict";
import { clearanceNeeded, displacedLitres, driverMeshParts, driverShape, meshVolume, reachBehindBaffle, shapeSections } from "../src/index.ts";

// docs/examples/drivers/example-audio/ex10-4.json
const EX10 = { cutout_mm: 232, cutout_rear_mm: 240, depth_mm: 135, depth_overall_mm: 148, frame_od_mm: 260, flange_mm: 8, magnet_od_mm: 156, magnet_h_mm: 62, vc_mm: 50, vented_pole: true };

test("driver shape: a datasheet's sizes are used as they are, nothing estimated", () => {
  const s = driverShape({ physical: EX10, sd_cm2: 330, size_in: 10 });
  assert.deepEqual(s.estimated, []);
  assert.deepEqual(s.frame, { d: 260 });
  assert.deepEqual(s.cutout, { d: 232 });
  assert.equal(s.cutoutRear, 240);
  assert.equal(s.flange, 8);
  assert.equal(s.depth, 135);
  assert.deepEqual(s.magnet, { d: 156, h: 62 });
  assert.ok(Math.abs(s.cone - 205) < 1, `cone ${s.cone}`);
  assert.equal(s.ventedPole, true);
});

test("driver shape: missing sizes are estimated, listed, and agree with each other", () => {
  for (const [label, input] of [
    ["only Sd", { sd_cm2: 330, size_in: 10 }],
    ["cutout and depth", { physical: { cutout_mm: 232, depth_mm: 135 }, sd_cm2: 330 }],
    ["overall depth only", { physical: { cutout_mm: 140, depth_overall_mm: 80 } }],
    ["nothing at all", {}],
    ["a dome tweeter", { sd_cm2: 7, form: "dome" as const }],
    ["a square faceplate", { physical: { frame_w_mm: 104, frame_h_mm: 104, cutout_mm: 75 }, sd_cm2: 7, form: "dome" as const }],
  ] as const) {
    const s = driverShape(input);
    const cut = "d" in s.cutout ? s.cutout.d : Math.min(s.cutout.w, s.cutout.h);
    const fr = "d" in s.frame ? s.frame.d : Math.min(s.frame.w, s.frame.h);
    assert.ok(s.estimated.length > 0, label);
    assert.ok(cut < fr, `${label}: cutout ${cut} < frame ${fr}`);
    assert.ok(s.magnet.d <= fr, `${label}: magnet ${s.magnet.d} fits the frame ${fr}`);
    assert.ok(s.magnet.h < s.depth, `${label}: magnet ${s.magnet.h} shorter than the depth ${s.depth}`);
    assert.ok(s.flange > 0 && s.flange < s.depth, `${label}: flange ${s.flange}`);
    assert.ok(s.cone <= fr, `${label}: cone ${s.cone}`);
  }
  // Only the missing ones are listed.
  assert.deepEqual(driverShape({ physical: { cutout_mm: 232, depth_mm: 135 }, sd_cm2: 330 }).estimated, ["frame", "flange", "magnet"]);
  // Overall depth stands in for the mounting depth, less the flange.
  const o = driverShape({ physical: { cutout_mm: 140, depth_overall_mm: 80, flange_mm: 6 } });
  assert.equal(o.depth, 74);
  assert.ok(o.estimated.includes("depth"));
});

test("driver sections: front, flush and rear mounts in an 18 mm baffle", () => {
  const s = driverShape({ physical: EX10, sd_cm2: 330 });
  const at = (m: Parameters<typeof shapeSections>[1]) => Object.fromEntries(shapeSections(s, m).map((x) => [x.part, x]));
  const front = at({ baffle_mm: 18 });
  assert.deepEqual([front.flange!.z0, front.flange!.z1], [-8, 0]);
  assert.equal(front.magnet!.z1, 135);
  assert.equal(front.magnet!.z1 - front.magnet!.z0, 62);
  assert.equal(front.basket!.z0, 18);
  const flush = at({ baffle_mm: 18, flush: true });
  assert.deepEqual([flush.flange!.z0, flush.flange!.z1], [0, 8]);
  assert.equal(flush.magnet!.z1, 143);
  const rear = at({ baffle_mm: 18, rear: true });
  assert.deepEqual([rear.flange!.z0, rear.flange!.z1], [18, 26]);
  assert.equal(rear.magnet!.z1, 153);
  // How far the motor reaches past the baffle's inner face.
  assert.equal(reachBehindBaffle(s, { baffle_mm: 18 }), 117);
  assert.equal(reachBehindBaffle(s, { baffle_mm: 18, flush: true }), 125);
  assert.equal(reachBehindBaffle(s, { baffle_mm: 18, rear: true }), 135);
  assert.equal(clearanceNeeded(s), 25);
  assert.equal(clearanceNeeded({ ventedPole: false }), 10);
  // Estimated parts are marked for the dashed outline.
  const e = Object.fromEntries(shapeSections(driverShape({ physical: { cutout_mm: 232, depth_mm: 135 }, sd_cm2: 330 }), { baffle_mm: 18 }).map((x) => [x.part, x.estimated]));
  assert.deepEqual(e, { flange: true, basket: false, magnet: true, cone: false });
});

test("driver mesh: closed convex frustums whose volume matches the sections", () => {
  const s = driverShape({ physical: EX10, sd_cm2: 330 });
  const secs = shapeSections(s, { baffle_mm: 18 });
  const parts = driverMeshParts(secs, { center: [388, 200, 172], normal: [1, 0, 0], explode: [1, 0, 0], id: "w", name: "Woofer", segments: 48 });
  assert.equal(parts.length, secs.length);
  for (const [k, p] of parts.entries()) {
    const sec = secs[k]!;
    assert.equal(p.role, secs[k]!.part === "cone" ? "cone" : "driver");
    assert.ok(p.convex);
    const exact = (Math.PI * (sec.z1 - sec.z0) * (sec.r0 ** 2 + sec.r0 * sec.r1 + sec.r1 ** 2)) / 3;
    const v = meshVolume(p.faces);
    assert.ok(v > 0, `${p.id}: faces point out`);
    assert.ok(Math.abs(v / exact - 1) < 0.01, `${p.id}: ${v.toFixed(0)} vs ${exact.toFixed(0)} mm³`);
  }
  // The motor is behind the baffle's front face (x smaller than the hole's centre).
  const xs = parts.find((p) => p.id === "w-magnet")!.faces.flatMap((f) => f.v.map((q) => q[0]));
  assert.ok(Math.max(...xs) <= 388 - (135 - 62) + 1e-6 && Math.min(...xs) >= 388 - 135 - 1e-6);
});

test("driver displacement: the solids behind the baffle's inner face", () => {
  const s = driverShape({ physical: EX10, sd_cm2: 330 });
  const rear = displacedLitres(shapeSections(s, { baffle_mm: 18, rear: true }), 18);
  const front = displacedLitres(shapeSections(s, { baffle_mm: 18 }), 18);
  // Rear mounted, the whole driver (flange too) is inside; front mounted, the part in the baffle isn't.
  assert.ok(rear > front && front > 0, `${rear} > ${front}`);
  // A 10" woofer behind the baffle: a few litres.
  assert.ok(rear > 2 && rear < 6, `${rear} l`);
  // The flange ring alone: π × 130² × 8 mm³.
  const flangeOnly = displacedLitres([{ part: "flange", z0: 18, r0: 130, z1: 26, r1: 130, estimated: false }], 18);
  assert.ok(Math.abs(flangeOnly - (Math.PI * 130 * 130 * 8) / 1e6) < 1e-9);
});
