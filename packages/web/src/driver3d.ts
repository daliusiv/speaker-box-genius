/**
 * The drivers in the 3D view (#836): each driver hole gets its way's driver (frame, basket,
 * motor, cone ring) as convex pieces that move with the wall they're on.
 */
import { driverMeshParts, shapeSections, type MeshPart } from "@sbg/engine";
import { mountOf, shapeOfWay, type Mechanics } from "./driverMechanics.ts";
import { wayFrameCm } from "./placement.ts";
import type { PreviewMesh } from "./preview3d.ts";
import { allWays, canonical, wayName } from "./speaker.ts";
import type { AppState } from "./state.ts";

/** The mesh with a driver in each driver hole: the way whose cutout is closest to the hole's (ways with the same cutout look alike). */
export function withDrivers(mesh: PreviewMesh, s: AppState, mech: ReadonlyMap<string, Mechanics | null>): PreviewMesh {
  const c = canonical(s);
  const shapes = allWays(c).map((view, i) => ({ view, shape: shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null), name: wayName(c, i) }));
  if (!shapes.length) return mesh;
  const cutOf = (k: number) => {
    const cut = shapes[k]!.shape.cutout;
    return "d" in cut ? cut.d : Math.min(cut.w, cut.h);
  };
  const added: MeshPart[] = [];
  for (const p of mesh.parts) {
    p.holes.forEach((h, n) => {
      if (h.kind !== "driver") return;
      let best = 0;
      for (let k = 1; k < shapes.length; k++) if (Math.abs(cutOf(k) - h.diameter) < Math.abs(cutOf(best) - h.diameter)) best = k;
      const { view, shape, name } = shapes[best]!;
      const secs = shapeSections(shape, mountOf(view, p.thickness ?? s.volume.wall_mm));
      added.push(...driverMeshParts(secs, { center: h.center, normal: h.normal, explode: p.explode, id: `${p.id}-driver-${n}`, name }));
    });
  }
  // A way whose cutout isn't known (#1128): no hole, but its driver at its frame size, as Front draws it.
  const baffle = mesh.parts.find((p) => p.id === "baffle");
  if (baffle)
    (mesh.bare ?? []).forEach((b, n) => {
      const it = shapes[b.way];
      if (!it) return;
      const fd = wayFrameCm(c.speaker.ways[b.way]?.role, it.view.volume.driverCutout_mm, it.view.ts.sd_cm2 ?? 50) * 10;
      const shape = { ...it.shape, frame: { d: fd }, cone: Math.min(it.shape.cone, fd) };
      const secs = shapeSections(shape, mountOf(it.view, baffle.thickness ?? s.volume.wall_mm));
      added.push(...driverMeshParts(secs, { center: b.center, normal: b.normal, explode: baffle.explode, id: `${baffle.id}-frame-${n}`, name: it.name }));
    });
  return { ...mesh, parts: [...mesh.parts, ...added] };
}
