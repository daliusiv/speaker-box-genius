/**
 * Each way's driver as drawn in Build (Side view, 3D): its database sizes (loaded once per
 * driver and kept for the session), with the cutout and depth typed on the Build sheet on
 * top, and every missing size estimated (engine `driverShape`).
 */
import { useEffect, useMemo, useState } from "react";
import { driverShape, type DriverShape, type DriverShapeInput, type ShapeSection } from "@sbg/engine";
import { loadDriverMechanics, type Physical } from "./library.ts";
import type { AppState } from "./state.ts";

export type Mechanics = { physical?: Physical; form?: string };

const loaded = new Map<string, Mechanics | null>();
const waiting = new Set<() => void>();

function want(id: string) {
  if (loaded.has(id)) return;
  loaded.set(id, null);
  // Offline, or no longer in the database: the driver is drawn from estimates.
  loadDriverMechanics(id).then(
    (m) => rememberMechanics(id, m),
    () => undefined,
  );
}

/**
 * A driver's sizes, loaded now if they aren't yet (null: offline, or not in the database). Add a way
 * waits for them, so the one cabinet sizes the new way's box deep enough for its driver (#1301).
 */
export function mechanicsNow(id: string): Promise<Mechanics | null> {
  const have = loaded.get(id);
  if (have) return Promise.resolve(have);
  return loadDriverMechanics(id).then(
    (m) => {
      rememberMechanics(id, m);
      return m;
    },
    () => null,
  );
}

/** Keep a driver's sizes for the session (as a load does). */
export function rememberMechanics(id: string, m: Mechanics | null): void {
  loaded.set(id, m);
  for (const f of waiting) f();
}

/** A driver's sizes if this session has loaded them already (the forum image draws without waiting). */
export function cachedMechanics(id: string | undefined): Mechanics | null {
  return id ? (loaded.get(id) ?? null) : null;
}

/** The folded line's driver for foldShapes: frame (largest side), flange and mounting depth (mm). */
export function foldDriverOf(view: AppState, mech: Mechanics | null | undefined): { frame: number; flange: number; depth: number } {
  const s = shapeOfWay(view, mech);
  return { frame: "d" in s.frame ? s.frame.d : Math.max(s.frame.w, s.frame.h), flange: s.flange, depth: s.depth };
}

/** The database sizes of these drivers (null until loaded, or not in the database); re-renders when one arrives. */
export function useMechanics(ids: readonly (string | undefined)[]): ReadonlyMap<string, Mechanics | null> {
  const [n, tick] = useState(0);
  const key = ids.filter(Boolean).join("|");
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    waiting.add(f);
    for (const id of ids) if (id) want(id);
    return () => void waiting.delete(f);
  }, [key]); // `key` stands for the ids.
  // A new map when one arrives, so memos that depend on it re-run.
  return useMemo(() => new Map(loaded), [n, key]);
}

const FORMS: readonly NonNullable<DriverShapeInput["form"]>[] = ["cone", "dome", "ring-radiator", "ribbon", "amt", "compression"];

/** One way's driver shape: the database's sizes, the Build sheet's cutout and depth over them, the rest estimated. */
export function shapeOfWay(view: AppState, mech: Mechanics | null | undefined): DriverShape {
  const physical: Physical = { ...(mech?.physical ?? {}) };
  if (view.volume.driverCutout_mm > 0) physical.cutout_mm = view.volume.driverCutout_mm;
  if (view.volume.driverDepth_mm > 0) physical.depth_mm = view.volume.driverDepth_mm;
  // A flange depth typed for the flush recess (#998), where the data only estimated it.
  if ((view.volume.driverFlange_mm ?? 0) > 0) physical.flange_mm = view.volume.driverFlange_mm;
  const form = FORMS.find((f) => f === mech?.form);
  return driverShape({ physical, ...(view.ts.sd_cm2 ? { sd_cm2: view.ts.sd_cm2 } : {}), ...(form ? { form } : {}) });
}

/** How a way's driver is mounted, for shapeSections: front or rear, flush or on the surface, in its wall's thickness. */
export function mountOf(view: AppState, baffle_mm = view.volume.wall_mm): { rear?: boolean; flush?: boolean; baffle_mm: number } {
  return { ...(view.volume.driverMount === "rear" ? { rear: true } : {}), ...(view.volume.driverFlush ? { flush: true } : {}), baffle_mm };
}

const mm = (x: number) => `${Math.round(x)}`;

/** "frame ⌀ 260 mm, flange 8 mm, 135 mm deep, magnet ⌀ 156 × 62 mm" (an estimated size reads "about …"). */
export function shapeText(s: DriverShape): string {
  const about = (k: DriverShape["estimated"][number]) => (s.estimated.includes(k) ? "about " : "");
  const frame = "d" in s.frame ? `⌀ ${mm(s.frame.d)} mm` : `${mm(s.frame.w)} × ${mm(s.frame.h)} mm`;
  const flange = Math.round(s.flange * 10) / 10;
  return `frame ${about("frame")}${frame}, flange ${about("flange")}${flange} mm, ${about("depth")}${mm(s.depth)} mm deep, magnet ${about("magnet")}⌀ ${mm(s.magnet.d)} × ${mm(s.magnet.h)} mm`;
}

/** A passive radiator's depth behind its flange, per mm of cutout (no motor: a shallow basket). Estimate. */
const PR_DEPTH_PER_CUTOUT = 0.35;

/** A passive radiator as drawn (no database sizes, so all estimated from its cutout): its frame diameter and flange, and the Side view's sections. */
export function prShape(cutout_mm: number, wall_mm: number): { frame: number; flange: number; depth: number; secs: ShapeSection[] } {
  const d = driverShape({ physical: { cutout_mm } });
  const frame = "d" in d.frame ? d.frame.d : Math.max(d.frame.w, d.frame.h);
  const depth = Math.max(wall_mm + 1, cutout_mm * PR_DEPTH_PER_CUTOUT);
  return {
    frame,
    flange: d.flange,
    depth,
    secs: [
      { part: "flange", z0: -d.flange, r0: frame / 2, z1: 0, r1: frame / 2, estimated: true },
      { part: "basket", z0: wall_mm, r0: cutout_mm / 2 - 2, z1: depth, r1: cutout_mm * 0.18, estimated: true },
    ],
  };
}
