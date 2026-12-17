/**
 * The content hash of a driver's traced curves (#1086): 12 hex digits of FNV-1a 64 over the packed
 * curves. Saved designs and share links name curves by it, so a retrace never changes what an old
 * link opens with. Pure (no node:crypto), so the browser and the headless tools agree.
 */
import type { TracedCurves } from "../../schema/src/index.ts";

type Curves = Pick<TracedCurves, "frd" | "zma" | "off">;

export function tracedHash(c: Curves): string {
  const text = JSON.stringify([c.frd ?? "", c.zma ?? "", (c.off ?? []).map((o) => [o.plane, o.deg, o.frd])]);
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0").slice(0, 12);
}

/** What a curves file holds: the curves and where they were read. */
export function curvesFile(t: TracedCurves, c: Curves = t) {
  return {
    url: t.url,
    page: t.page,
    ...(t.measured_on ? { measured_on: t.measured_on } : {}),
    ...(t.ref ? { ref: t.ref } : {}),
    ...(c.frd ? { frd: c.frd } : {}),
    ...(c.zma ? { zma: c.zma } : {}),
    ...(c.off?.length ? { off: c.off } : {}),
  };
}
