/**
 * Every per-case rule of the app matrix (rules 1–2, 4–41) on a built project and its run: tier T1
 * runs it on each generated case (appMatrix.test.ts), tier T2 on the project an action sequence
 * ends with (appMatrixSequences.test.ts).
 */
import { canonical } from "../../src/speaker.ts";
import type { AppState } from "../../src/state.ts";
import { check as cabinetCheck } from "../cabinetChecks.ts";
import type { AnyRule } from "./known.ts";
import { bandpassSizing, fbAsCut, finite, hugeSealed, impedance, lowZ, ownLimits, pair, qtc, slope, suggestions, units, voltsLinear, wattsVolts } from "./rules.ts";
import { buildRules } from "./rulesBuild.ts";
import { stateRules } from "./rulesState.ts";
import { systemRules } from "./rulesSystem.ts";
import type { Ran } from "./run.ts";

export async function fullSet(s: AppState, r: Ran): Promise<[AnyRule, string][]> {
  const out: [AnyRule, string][] = [];
  out.push(
    ...finite(r),
    ...fbAsCut(r),
    ...ownLimits(r),
    ...bandpassSizing(s),
    ...suggestions(s),
    ...qtc(r),
    ...slope(s),
    ...hugeSealed(s),
    ...lowZ(s),
    ...impedance(r),
    ...wattsVolts(s),
    ...voltsLinear(s),
    ...pair(s),
    ...units(s),
    ...systemRules(r),
    ...buildRules(r.state, r.checks),
  );
  // Rule 34: the cabinet matrix's rules (cabinetChecks.ts) on this case too, on a box as that
  // matrix has them (a tube, sphere or tapered box has its own build sheet, no cut list: buildCut.ts).
  if (canonical(r.state).volume.shape === "box") for (const b of cabinetCheck(r.state).broken) out.push(["cabinet", b]);
  out.push(...(await stateRules(s, r)));
  return out;
}
