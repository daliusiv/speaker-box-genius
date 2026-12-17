// Input power and efficiency against Hornresp's exports of the box cases (its "All Chart Data"
// carries Pin and Efficiency beside SPL). Hornresp's efficiency adds each output's own power —
// the cone's, and the port's or passive radiators' — as if they were far apart (no interference),
// each a baffled piston of its area. The app's power breakdown counts the sound the box as a whole
// radiates (cone and port side by side cancel below the tuning), so a ported or PR box is checked
// here the way Hornresp counts it, from the app's own cone, port and PR motion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HORNRESP_AIR, HORNRESP_BOX_DIR, HORNRESP_BOX_F_MAX, HORNRESP_DRIVER, hornrespBoxIds, hornrespDriver, interp, readBoxCase, readTable } from "../validation/hornresp.ts";
import { simulate } from "../src/simulate.ts";
import { driverModel } from "../src/model.ts";
import { pistonPowerFactor } from "../src/line.ts";

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const p95 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)]!;

for (const id of hornrespBoxIds()) {
  const file = join(HORNRESP_BOX_DIR, id, "hornresp.txt");
  if (!existsSync(file)) continue;
  const rows = readTable(file).filter((x) => x.Freq! <= HORNRESP_BOX_F_MAX);
  if (rows[0]?.Efficiency === undefined || rows[0]?.Pin === undefined) continue;
  test(`Hornresp box ${id}: input power within 0.5 % (2 % at the 95th percentile), efficiency within 1 % (3.5 %)`, () => {
    const c = readBoxCase(id);
    const driver = { ...hornrespDriver(c.driver ?? HORNRESP_DRIVER, c.frontAir), ...(c.semi ? { semi: c.semi } : {}), ...(c.fdd ? { fdd: c.fdd } : {}) };
    const r = simulate(driver, c.input, {
      power: 2.83, convention: "volts", fMin: 10, fMax: 1000, points: 8000, air: HORNRESP_AIR, drivers: c.drivers, wiring: c.wiring, portModel: c.portModel, leakage: c.leakage, coneLoad: c.coneLoad,
      coilTemp_C: c.coilTemp_C, rg: c.rg, splFrom: c.splFrom, highPass: c.highPass, eq: c.eq, passive: c.passive, space: c.space, powerBreakdown: true,
    });
    const pinErr = rows.map((x) => Math.abs(interp(r.freq, r.power!.inW, x.Freq!) / x.Pin! - 1) * 100);
    // (The full-space ported box, n02, reaches 1.9 %: the app keeps half-space air loads in full space, docs/validation.md.)
    assert.ok(mean(pinErr) < 0.5 && p95(pinErr) < 2, `Pin: mean ${mean(pinErr).toFixed(2)} %, p95 ${p95(pinErr).toFixed(2)} %`);
    const spaceK = c.space === "full" ? 4 * Math.PI : 2 * Math.PI;
    // Power of one output: volume velocity U (peak) from a baffled piston of the given area.
    const power = (w: number, u: number, area: number) => (HORNRESP_AIR.rho * w * w * u * u * pistonPowerFactor(area, w, HORNRESP_AIR) ** 2) / (2 * spaceK * HORNRESP_AIR.c);
    const sd = driverModel(c.driver ?? HORNRESP_DRIVER, HORNRESP_AIR).sd * (c.drivers ?? 1);
    const separate = (f: number) => {
      const w = 2 * Math.PI * f;
      let p = power(w, w * (interp(r.freq, r.excursionMm, f) / 1000) * sd, sd);
      const inp = c.input;
      if (inp.kind === "vented" && r.portVelocity) {
        const d = (inp.port as { diameter_cm?: number }).diameter_cm;
        const a = d ? Math.PI * (d / 200) ** 2 : ((inp.port as { w_cm?: number }).w_cm ?? 0) * ((inp.port as { h_cm?: number }).h_cm ?? 0) / 1e4;
        const n = inp.portCount ?? 1;
        p += power(w, interp(r.freq, r.portVelocity, f) * a * n, a * n);
      } else if (inp.kind === "passive-radiator" && r.prGroups) {
        const groups = [{ sd: inp.pr.sd_cm2, count: inp.prCount ?? 1 }, ...(inp.extraPrs ?? []).map((g) => ({ sd: g.pr.sd_cm2, count: g.count }))];
        r.prGroups.forEach((g, k) => {
          const a = (groups[k]!.sd / 1e4) * groups[k]!.count;
          p += power(w, w * (interp(r.freq, g.excursionMm, f) / 1000) * a, a);
        });
      } else if (inp.kind !== "sealed" && inp.kind !== "infinite-baffle") return null;
      return (100 * p) / interp(r.freq, r.power!.inW, f);
    };
    const effErr = rows.filter((x) => x.Efficiency! > 1e-3).flatMap((x) => {
      const e = separate(x.Freq!);
      return e === null ? [] : [Math.abs(e / x.Efficiency! - 1) * 100];
    });
    if (!effErr.length) return;
    assert.ok(mean(effErr) < 1 && p95(effErr) < 3.5, `efficiency: mean ${mean(effErr).toFixed(2)} %, p95 ${p95(effErr).toFixed(2)} %`);
  });
}
