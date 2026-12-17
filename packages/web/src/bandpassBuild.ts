/**
 * A bandpass box as Build makes it (#840): the volume calculator's box is the rear chamber, a
 * shelf divider on top carries the driver(s) firing up into the front chamber (Dalius, #840 Q1:
 * stacked). The geometry is the engine's `bandpassBox`; this reads the app state into it.
 */
import { prCutoutOf } from "./prMounting.ts";
import { bandpassBox, shapeSections, type BandpassBox, type BandpassOpening, type ShapeSection } from "@sbg/engine";
import { cachedMechanics, mountOf, shapeOfWay, type Mechanics } from "./driverMechanics.ts";
import { cutoutFromSd } from "./placement.ts";
import { linkedDesign } from "./sim.ts";
import { speakerDesign } from "./speaker.ts";
import type { AppState, BandpassDesign, PortFields, PrGroupState } from "./state.ts";
import { clearances, type Clearance } from "./frames.ts";

/**
 * The calculator's box is a bandpass's rear chamber: its design, when it's a Box shape. Not when the
 * way's box in the speaker is a line, an infinite or an open baffle: Build doesn't link the
 * calculator to those, so an older bandpass link would draw a bandpass beside them.
 */
export function bandpassOfBox(s: AppState): BandpassDesign | null {
  const d = linkedDesign(s);
  if (d?.kind !== "bandpass" || s.volume.shape !== "box") return null;
  const way = s.speaker?.ways[s.speaker.viewWay ?? 0];
  const built = way ? speakerDesign(s, way.inSpeaker) : null;
  return built && (built.kind === "line" || built.kind === "ib" || built.kind === "ob") ? null : d;
}

const frustum = (h: number, r0: number, r1: number) => (Math.PI / 3) * h * (r0 * r0 + r0 * r1 + r1 * r1);

/** What a driver puts in front of its mounting face (mm³): the part of each solid at z < 0. */
export function frontVolume(secs: readonly ShapeSection[]): number {
  let v = 0;
  for (const x of secs) {
    if (x.part === "cone" || x.z0 >= 0) continue;
    const z1 = Math.min(0, x.z1);
    const r1 = x.z1 === x.z0 ? x.r1 : x.r0 + ((x.r1 - x.r0) * (z1 - x.z0)) / (x.z1 - x.z0);
    v += frustum(z1 - x.z0, x.r0, r1);
  }
  return v;
}

/** A chamber's opening for the engine: its ports (tube outside as the hole) or its passive radiators. */
function openingOf(s: AppState, kind: "port" | "pr", p: PortFields, prs: readonly PrGroupState[], group = 0): BandpassOpening | null {
  const v = s.volume;
  if (kind === "pr") {
    const count = prs.reduce((n, g) => n + g.count, 0);
    if (!count) return null;
    // One hole size per chamber (the engine lays out one size): its first group's (#999; `group` = its index in volume.prs).
    const diameter = prCutoutOf(v, group, { sd_cm2: prs[0]!.params.sd_cm2 });
    return { kind: "pr", count, diameter, takes_l: Math.max(0, v.prDisp_l) };
  }
  if (!(p.count > 0)) return null;
  const length = p.length_cm * 10;
  if (p.shape === "slot") {
    const slot = { width: p.slotWidth_cm * 10, height: p.slotHeight_cm * 10 };
    // The channel's air and its one extra wall.
    return { kind: "port", count: p.count, diameter: slot.height, slot, length, takes_l: (slot.width * (slot.height + v.wall_mm) * length) / 1e6 };
  }
  const hole = (p.diameter_cm + 2 * (p.flare_cm ?? 0)) * 10 + 2 * v.portWall_mm;
  const outside = p.diameter_cm * 10 + 2 * v.portWall_mm;
  return { kind: "port", count: p.count, diameter: hole, length, takes_l: ((Math.PI / 4) * outside * outside * length) / 1e6 };
}

/** The bandpass box as built, or null when the box isn't a bandpass's (or can't be built as entered). Sizes: the driver's from the database once loaded. */
export function bandpassBuildOf(s: AppState, mech: Mechanics | null = cachedMechanics(s.driverOrigin)): BandpassBox | null {
  const d = bandpassOfBox(s);
  if (!d) return null;
  const v = s.volume;
  const shape = shapeOfWay(s, mech);
  const secs = shapeSections(shape, mountOf(s, v.wall_mm));
  const cut = v.driverCutout_mm > 0 ? v.driverCutout_mm : "d" in shape.cutout ? shape.cutout.d : Math.min(shape.cutout.w, shape.cutout.h);
  const frame = "d" in shape.frame ? shape.frame.d : Math.max(shape.frame.w, shape.frame.h);
  const count = Math.max(1, s.drivers);
  // Above the divider: the flange (and a surface-mounted frame's lip), then the cone's travel.
  const above = Math.max(0, ...secs.map((x) => -Math.min(x.z0, x.z1))) + Math.max(0, s.xmax_mm || 0);
  try {
    return bandpassBox({
      width: v.width_cm * 10,
      height: v.height_cm * 10,
      depth: v.depth_cm * 10,
      wall: v.wall_mm,
      order: d.order,
      drivers: { count, cutout: cut, frame, above, takes_l: (frontVolume(secs) * count) / 1e6 },
      front: { vb_l: d.frontVb_l, opening: openingOf(s, d.frontOpening, d.front, d.frontPrs) },
      rear: d.order === "4" ? null : openingOf(s, d.rearOpening, d.rear, d.rearPrs, d.frontOpening === "pr" ? d.frontPrs.length : 0),
    });
  } catch {
    return null;
  }
}

/** Room under the motor of a bandpass box's driver (#840): from the divider down to the rear chamber's floor. Empty when the box isn't a bandpass's. */
export function bandpassClearances(view: AppState, mech: Mechanics | null = cachedMechanics(view.driverOrigin)): Clearance[] {
  const b = bandpassBuildOf(view, mech);
  if (!b) return [];
  return clearances([{ way: 0, shape: shapeOfWay(view, mech), mount: mountOf(view, view.volume.wall_mm), room_mm: b.rearInside.height, behind: "floor" }]);
}
