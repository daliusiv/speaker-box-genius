/**
 * The app's state as a SimRequest, so a share link can be read, changed and simulated again.
 * Built from the link form itself (compactState: only what differs from the app's defaults),
 * so buildState(fromState(s)) gives back the same state, driver values and all. One difference:
 * with the baffle on, a way nobody placed comes back as placed by hand, at the layout's spot.
 */
import { compactState, DEFAULT_STATE, type AppState } from "../../web/src/state.ts";
import { passiveOfNetwork, viewOf } from "../../web/src/speaker.ts";
import { driverPlace, frontSize, subOnly } from "../../web/src/sim.ts";
import type { DesignSpec, DriverSpec, SimRequest } from "./request.ts";
import { TS_KEYS } from "./request.ts";

export function fromState(s: AppState): SimRequest {
  const c = compactState(s) as Record<string, unknown>;
  const driver: DriverSpec = { name: s.driverName };
  if (s.driverOrigin) driver.id = s.driverOrigin;
  for (const k of TS_KEYS) {
    const v = s.ts[k];
    if (typeof v === "number") (driver as Record<string, unknown>)[k] = v;
  }
  for (const k of ["nominal_ohms", "le_mh", "l2_mh", "r2_ohm", "xmax_mm", "pe_w", "rth_k_w", "tmax_C"] as const) driver[k] = s[k];
  if (s.semi) driver.semi = s.semi;
  if (s.fdd) driver.fdd = s.fdd;
  if (s.dvc.on) driver.dvc = s.dvc;

  const designs = ((c.designs as Record<string, unknown>[]) ?? []).map((d, i): DesignSpec => {
    const { id: _id, on: _on, ...rest } = d;
    return { ...rest, kind: s.designs[i]!.kind } as DesignSpec;
  });
  const req: SimRequest = {
    driver,
    count: s.drivers,
    wiring: s.wiring,
    isobaric: s.isobaric,
    ...(s.isobaric ? { isoCoils: s.isoCoils } : {}),
    drive: s.drive === "volts" ? { volts: s.volts } : { watts: s.power },
    designs,
  };
  for (const k of ["settings", "highPass", "lowPass", "roomGain", "baffle", "volume", "eq", "measured", "compare"] as const) {
    if (c[k] !== undefined) (req as unknown as Record<string, unknown>)[k] = c[k];
  }
  // The low-pass acts only when every way is a subwoofer. A request keeps way 0 alone, so a
  // subwoofer taken out of a bigger speaker would start to use one the app ignores.
  if (s.speaker.ways.length > 1 && !subOnly(s)) delete req.lowPass;
  // A request is one way: the driver's place on the front and its parts are way 0's. With the
  // baffle on, the place is always written (the request reads baffle.x_cm / y_cm as the place,
  // #1605): placed by hand, else where the app's default layout puts the woofer on its own (the
  // other ways of a multi-way speaker aren't part of the request).
  const w = s.speaker.ways[0];
  // Its role picks the frequency range the app works in (#1605); a woofer's is what a request without one gets.
  if (w && w.role !== "woofer") req.role = w.role;
  if (w && s.baffle.on) {
    const v0 = viewOf(s, 0);
    const v = s.speaker.ways.length > 1 ? { ...v0, speaker: DEFAULT_STATE.speaker } : v0;
    const { w: W, h: H } = frontSize(v);
    const p = W > 0 && H > 0 ? driverPlace(v, W, H) : null;
    const x = w.x_cm ?? p?.x_cm ?? null;
    const y = w.y_cm ?? p?.y_cm ?? null;
    req.baffle = { ...(req.baffle ?? {}), ...(x !== null ? { x_cm: x } : {}), ...(y !== null ? { y_cm: y } : {}) };
  }
  const passive = w ? passiveOfNetwork(w.network) : null;
  if (passive) req.passive = passive;
  return req;
}
