/**
 * A driver's outline for the Side view and the 3D view, from the database's mechanical fields
 * (schema `Physical`), with every missing size estimated from the ones that are there.
 *
 * The outline is a few round sections along the driver's axis (flange, basket, motor; a cone
 * ring in front), each a frustum, so the Side view draws them as trapezoids and the 3D view
 * spins them into solids (driverMeshParts). Lengths in mm; z runs from the mounting surface
 * (the back of the flange, on the baffle's front face for a front mount) into the box.
 *
 * Estimates (ESTIMATE): fixed ratios to start with, to be refitted from the database's own
 * drivers that publish both sizes once the importers have filled them (`pnpm db:shape-ratios`).
 */

import type { MeshFace, MeshPart } from "./mesh.ts";
import type { Vec3 } from "./panels.ts";

/** The `physical` fields this reads (packages/schema/src/index.ts). */
export interface DriverPhysical {
  cutout_mm?: number;
  cutout_rear_mm?: number;
  cutout_w_mm?: number;
  cutout_h_mm?: number;
  depth_mm?: number;
  depth_overall_mm?: number;
  frame_od_mm?: number;
  frame_w_mm?: number;
  frame_h_mm?: number;
  flange_mm?: number;
  magnet_od_mm?: number;
  magnet_h_mm?: number;
  dome_mm?: number;
  vc_mm?: number;
  vented_pole?: boolean;
}

export interface DriverShapeInput {
  physical?: DriverPhysical;
  /** Cone (or dome) area, cm². */
  sd_cm2?: number;
  /** Nominal size, inches. */
  size_in?: number;
  form?: "cone" | "dome" | "ring-radiator" | "ribbon" | "amt" | "compression";
}

export type ShapeKey = "cutout" | "frame" | "flange" | "depth" | "magnet" | "cone";

export interface DriverShape {
  /** Round frame (`d`) or square/rectangular (`w` × `h`). */
  frame: { d: number } | { w: number; h: number };
  /** Front-mount hole: round (`d`) or rectangular. */
  cutout: { d: number } | { w: number; h: number };
  /** Rear-mount hole, when the datasheet gives one. */
  cutoutRear?: number;
  flange: number;
  /** Mounting depth: back of the flange to the rearmost point. */
  depth: number;
  magnet: { d: number; h: number };
  /** Radiating diameter (cone, or dome). */
  cone: number;
  dome: boolean;
  ventedPole: boolean;
  /** The sizes that are estimates, not from the datasheet. */
  estimated: ShapeKey[];
}

/** Starting ratios for the estimates (see the file comment). */
export const ESTIMATE = {
  /** Cutout from the cone's diameter: as `cutoutFromSd` in the app's placement, so the Side view and the cut list agree (the database's median is 1.09, 1,682 drivers, 30 Nov). */
  cutoutPerCone: 1.12,
  /** Cutout from the nominal size when there's no Sd either. */
  cutoutPerSize: 0.9,
  /** Frame = cutout × a + b (a: database median, 277 drivers, 30 Nov). */
  frameA: 1.09,
  frameB: 12,
  /** Flange = a + cutout × b, at most `flangeMax` (b: database median, 284 drivers, 30 Nov). */
  flangeA: 4,
  flangeB: 0.008,
  flangeMax: 14,
  /** Mounting depth = cutout × a + b (cones; a from the database's median, 1,610 drivers, 30 Nov); domes and other flat forms use `depthDome`. */
  depthA: 0.48,
  depthB: 10,
  depthDome: 0.45,
  /** Magnet: diameter from the cutout, height from the depth (database medians, 262 and 73 drivers, 30 Nov). */
  magnetPerCutout: 0.59,
  magnetPerDepth: 0.31,
  /** The basket narrows to this share of the magnet at the motor. */
  basketBackPerMagnet: 0.45,
} as const;

const coneOfSd = (sd_cm2: number) => 20 * Math.sqrt(sd_cm2 / Math.PI);
const round1 = (x: number) => Math.round(x * 10) / 10;

/** The driver's sizes, every missing one estimated (listed in `estimated`). */
export function driverShape(d: DriverShapeInput): DriverShape {
  const p = d.physical ?? {};
  const est: ShapeKey[] = [];
  const flat = d.form !== undefined && d.form !== "cone";

  const coneD = p.dome_mm ?? (d.sd_cm2 ? coneOfSd(d.sd_cm2) : undefined);
  let cutout: DriverShape["cutout"];
  if (p.cutout_w_mm && p.cutout_h_mm) cutout = { w: p.cutout_w_mm, h: p.cutout_h_mm };
  else if (p.cutout_mm) cutout = { d: p.cutout_mm };
  else {
    est.push("cutout");
    const fromCone = coneD ? coneD * ESTIMATE.cutoutPerCone : undefined;
    cutout = { d: round1(fromCone ?? (d.size_in ?? 6.5) * 25.4 * ESTIMATE.cutoutPerSize) };
  }
  // One size for the ratios: a round cutout's diameter, a rectangular one's smaller side.
  const cut = "d" in cutout ? cutout.d : Math.min(cutout.w, cutout.h);

  let frame: DriverShape["frame"];
  if (p.frame_w_mm && p.frame_h_mm) frame = { w: p.frame_w_mm, h: p.frame_h_mm };
  else if (p.frame_od_mm) frame = { d: p.frame_od_mm };
  else {
    est.push("frame");
    frame = "d" in cutout ? { d: round1(cut * ESTIMATE.frameA + ESTIMATE.frameB) } : { w: round1(cutout.w * ESTIMATE.frameA + ESTIMATE.frameB), h: round1(cutout.h * ESTIMATE.frameA + ESTIMATE.frameB) };
  }
  const frameMin = "d" in frame ? frame.d : Math.min(frame.w, frame.h);

  const flange = p.flange_mm ?? (est.push("flange"), round1(Math.min(ESTIMATE.flangeMax, ESTIMATE.flangeA + cut * ESTIMATE.flangeB)));

  let depth = p.depth_mm;
  if (depth === undefined) {
    est.push("depth");
    depth = p.depth_overall_mm !== undefined ? Math.max(flange + 1, p.depth_overall_mm - flange) : round1(flat ? cut * ESTIMATE.depthDome : cut * ESTIMATE.depthA + ESTIMATE.depthB);
  }

  let magnet: DriverShape["magnet"];
  if (p.magnet_od_mm !== undefined && p.magnet_h_mm !== undefined) magnet = { d: p.magnet_od_mm, h: p.magnet_h_mm };
  else {
    est.push("magnet");
    magnet = {
      d: p.magnet_od_mm ?? round1(Math.min(frameMin, cut * ESTIMATE.magnetPerCutout)),
      h: p.magnet_h_mm ?? round1(depth * ESTIMATE.magnetPerDepth),
    };
  }
  // Keep the motor behind the basket's mouth, whatever the data says.
  magnet.h = Math.min(magnet.h, depth * 0.9);

  let cone = coneD;
  if (cone === undefined) {
    est.push("cone");
    cone = round1(cut / ESTIMATE.cutoutPerCone);
  }
  return {
    frame,
    cutout,
    ...(p.cutout_rear_mm !== undefined ? { cutoutRear: p.cutout_rear_mm } : {}),
    flange,
    depth,
    magnet,
    cone: Math.min(cone, frameMin),
    dome: flat,
    ventedPole: !!p.vented_pole,
    estimated: est,
  };
}

/** One round section of the outline: radius r0 at z0 to r1 at z1 (mm, z into the box from the baffle's front face). */
export interface ShapeSection {
  part: "flange" | "basket" | "magnet" | "cone";
  z0: number;
  r0: number;
  z1: number;
  r1: number;
  /** Drawn dashed: an estimated size. */
  estimated: boolean;
}

/**
 * The outline along the axis, for a front or rear mount in a baffle `baffle_mm` thick (and a
 * flush recess as deep as the flange, front mount only). z = 0 is the baffle's front face; the
 * flange of a surface front mount sits in front of it (negative z).
 */
export function shapeSections(s: DriverShape, mount: { rear?: boolean; flush?: boolean; baffle_mm: number }): ShapeSection[] {
  const fr = ("d" in s.frame ? s.frame.d : Math.min(s.frame.w, s.frame.h)) / 2;
  const cutR = ("d" in s.cutout ? s.cutout.d : Math.min(s.cutout.w, s.cutout.h)) / 2;
  const isEst = (k: ShapeKey) => s.estimated.includes(k);
  // The mounting surface: in front of the baffle, in a flush recess, or behind it.
  const z0 = mount.rear ? mount.baffle_mm : mount.flush ? s.flange : 0;
  const magBack = z0 + s.depth;
  const magFront = magBack - s.magnet.h;
  const basketFront = mount.rear ? z0 + s.flange : Math.max(z0, mount.baffle_mm);
  const basketBack = Math.max(s.magnet.d * ESTIMATE.basketBackPerMagnet, 6) / 2;
  const sections: ShapeSection[] = [
    { part: "flange", z0: z0 - (mount.rear ? -s.flange : s.flange), r0: fr, z1: z0, r1: fr, estimated: isEst("frame") || isEst("flange") },
    { part: "basket", z0: basketFront, r0: Math.min(cutR, fr) - 2, z1: magFront, r1: basketBack, estimated: isEst("cutout") || isEst("depth") },
    { part: "magnet", z0: magFront, r0: s.magnet.d / 2, z1: magBack, r1: s.magnet.d / 2, estimated: isEst("magnet") },
    { part: "cone", z0: z0 - (mount.rear ? 0 : s.flange) - 0.5, r0: s.cone / 2, z1: z0 - (mount.rear ? 0 : s.flange), r1: s.cone / 2, estimated: isEst("cone") },
  ];
  // A section can't turn inside out (a very shallow driver): keep every one at least 1 mm long.
  for (const sec of sections) if (sec.z1 < sec.z0) [sec.z0, sec.z1] = [sec.z1, sec.z0];
  for (const sec of sections) if (sec.z1 - sec.z0 < 1) sec.z1 = sec.z0 + 1;
  return sections;
}

/** How far the motor reaches behind the baffle's inner face (mm): what the clearance check measures from. */
export function reachBehindBaffle(s: DriverShape, mount: { rear?: boolean; flush?: boolean; baffle_mm: number }): number {
  const z0 = mount.rear ? mount.baffle_mm : mount.flush ? s.flange : 0;
  return z0 + s.depth - mount.baffle_mm;
}

/**
 * The driver's volume inside the box (litres): its frame, basket and motor as solids, from the
 * baffle's inner face back. Used for a rear-mounted driver (decision 8: a front-mounted one keeps
 * the usual cutout × depth estimate, so existing designs don't change).
 */
export function displacedLitres(sections: ShapeSection[], baffle_mm: number): number {
  let mm3 = 0;
  for (const s of sections) {
    if (s.part === "cone") continue;
    const z0 = Math.max(s.z0, baffle_mm);
    if (s.z1 <= z0) continue;
    const at = (z: number) => s.r0 + ((s.r1 - s.r0) * (z - s.z0)) / (s.z1 - s.z0 || 1);
    const a = at(z0), b = s.r1;
    mm3 += (Math.PI * (s.z1 - z0) * (a * a + a * b + b * b)) / 3;
  }
  return mm3 / 1e6;
}

/** Room the motor needs behind it (mm): 10, or 25 for a vented pole (decision 5). */
export const clearanceNeeded = (s: Pick<DriverShape, "ventedPole">) => (s.ventedPole ? 25 : 10);

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossV = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotV = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unitV = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * The driver as 3D pieces (one convex frustum per section), for a hole at `center` on a wall
 * whose outward normal is `normal` (mesh frame: mm, x depth, y height, z width). Each piece
 * moves with its wall (`explode`) when the box is taken apart.
 */
export function driverMeshParts(sections: ShapeSection[], at: { center: Vec3; normal: Vec3; explode: Vec3; id: string; name: string; segments?: number }): MeshPart[] {
  const n = unitV(at.normal);
  const inward: Vec3 = [-n[0], -n[1], -n[2]];
  // Two directions across the axis.
  const helper: Vec3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unitV(crossV(n, helper));
  const v = crossV(n, u);
  const N = at.segments ?? 24;
  const point = (z: number, r: number, k: number): Vec3 => {
    const t = (2 * Math.PI * k) / N;
    const c = Math.cos(t) * r, s = Math.sin(t) * r;
    return [at.center[0] + inward[0] * z + u[0] * c + v[0] * s, at.center[1] + inward[1] * z + u[1] * c + v[1] * s, at.center[2] + inward[2] * z + u[2] * c + v[2] * s];
  };
  const faceOf = (pts: Vec3[], out: Vec3, smooth: boolean): MeshFace => {
    let nn = unitV(crossV(sub(pts[1]!, pts[0]!), sub(pts[2]!, pts[0]!)));
    if (dotV(nn, out) < 0) {
      pts = [...pts].reverse();
      nn = [-nn[0], -nn[1], -nn[2]];
    }
    return { v: pts, n: nn, ...(smooth ? { smooth } : {}) };
  };
  return sections.map((sec) => {
    const a = Array.from({ length: N }, (_, k) => point(sec.z0, sec.r0, k));
    const b = Array.from({ length: N }, (_, k) => point(sec.z1, sec.r1, k));
    const mid = point((sec.z0 + sec.z1) / 2, 0, 0);
    const faces: MeshFace[] = [faceOf(a, n, false), faceOf(b, inward, false)];
    for (let k = 0; k < N; k++) {
      const j = (k + 1) % N;
      const quad = [a[k]!, a[j]!, b[j]!, b[k]!];
      faces.push(faceOf(quad, sub(quad[0]!, mid), true));
    }
    return {
      id: `${at.id}-${sec.part}`,
      name: `${at.name} ${sec.part}`,
      role: sec.part === "cone" ? "cone" : "driver",
      faces,
      convex: true,
      explode: at.explode,
      holes: [],
    };
  });
}
