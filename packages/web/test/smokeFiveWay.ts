/** #1301: the 8 Dec smoke test's 5-way, added one way at a time as Add a way does (its drivers' sizes loaded first). */
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, fitFrontForWays } from "../src/cabinet.ts";
import { rememberMechanics } from "../src/driverMechanics.ts";
import { driverFromRecord } from "../src/library.ts";
import { copyOfWay, newWayFields } from "../src/newWayFields.ts";
import { addWay, type WayRole } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

export function drv(p: string) {
  const rec = JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8"));
  // Add a way loads the driver's sizes before it sizes the cabinet (App: mechanicsNow).
  rememberMechanics(p, { ...(rec.physical ? { physical: rec.physical } : {}), ...(rec.form ? { form: rec.form } : {}) });
  return driverFromRecord(p, rec);
}

export function smokeFiveWay(): AppState {
  let s: AppState = cabinetStep(withDriver(DEFAULT_STATE, drv("sb-acoustics/sb23nrxs45-8")));
  const add = (role: WayRole, fields: Parameters<typeof addWay>[2]) => {
    const r = addWay(s, role, fields);
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(fitFrontForWays(r.state));
  };
  add("woofer", copyOfWay(s, 0, 1));
  add("subwoofer", newWayFields(s, drv("18-sound/8cx401f"), "sealed", 1));
  add("tweeter", newWayFields(s, drv("sb-acoustics/sb29rdac-c000-4"), "none", 1));
  add("mid", newWayFields(s, drv("purifi/ptt5-25x04-naa-05"), "sealed", 1));
  return s;
}


/** #1301 item 6: a 3-way (SB23 woofer, Purifi mid in its box, SB29 tweeter) 34 cm wide and 40 cm deep. */
export function threeWayMidBox(): AppState {
  let s: AppState = cabinetStep(withDriver(DEFAULT_STATE, drv("sb-acoustics/sb23nrxs45-8")));
  const add = (role: WayRole, fields: Parameters<typeof addWay>[2]) => {
    const r = addWay(s, role, fields);
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(fitFrontForWays(r.state));
  };
  add("mid", newWayFields(s, drv("purifi/ptt5-25x04-naa-05"), "sealed", 1));
  add("tweeter", newWayFields(s, drv("sb-acoustics/sb29rdac-c000-4"), "none", 1));
  return cabinetStep({ ...s, speaker: { ...s.speaker!, cabinet: { ...s.speaker!.cabinet, solve: "height" } }, volume: { ...s.volume, depth_cm: 40, width_cm: 34 } });
}
