import { simulate } from "@sbg/engine";
import type { AppState, DesignState } from "../../src/state.ts";
import { driverInputOf, enclosureOf, simOptionsOf, solveDriver } from "../../src/sim.ts";

/** A "measurement": the app's own impedance for the box acting `gain` % bigger with Qa `qa`, with some ripple. */
export function sweep(s: AppState, d: DesignState, gain: number, qa: number, ripple = 0, vasScale = 1) {
  const drv = driverInputOf(s, solveDriver(s));
  const r = simulate(
    { ...drv, vas_l: drv.vas_l * vasScale },
    enclosureOf(d, d.vb_l * (1 + gain / 100), { ...s.settings.losses, qa }),
    { ...simOptionsOf(s), fMin: 5, fMax: 2000, points: 400, highPass: null },
  );
  return { f: [...r.freq], v: [...r.impedanceOhm].map((z, i) => z * (1 + ripple * Math.sin(i * 1.7))) };
}
