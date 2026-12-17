/**
 * The ratios behind the driver-shape estimates (packages/engine/src/driverShape.ts ESTIMATE),
 * measured on the database's own drivers that publish both sizes: median and spread per ratio,
 * with how many drivers it rests on. Run after an import that adds mechanical fields, and copy
 * a ratio into ESTIMATE when it rests on enough drivers (say 50) and differs.
 *
 *   pnpm db:shape-ratios
 */
import { ESTIMATE } from "../../engine/src/driverShape.ts";
import { loadDatabase } from "./load.ts";

const db = loadDatabase();
type Row = { cutout: number; frame?: number; flange?: number; depth?: number; magnet?: number; magnetH?: number; cone?: number; form?: string };
const rows: Row[] = [];
for (const { data: d } of [...db.drivers, ...db.passiveRadiators]) {
  const p = d.physical;
  if (!p?.cutout_mm) continue;
  const sd = "ts" in d ? d.ts.sd_cm2 : d.params.sd_cm2;
  rows.push({ cutout: p.cutout_mm, frame: p.frame_od_mm, flange: p.flange_mm, depth: p.depth_mm, magnet: p.magnet_od_mm, magnetH: p.magnet_h_mm, cone: sd ? 20 * Math.sqrt(sd / Math.PI) : undefined, form: "form" in d ? d.form : undefined });
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};
const iqr = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? `${s[Math.floor(s.length / 4)]!.toFixed(3)}–${s[Math.floor((3 * s.length) / 4)]!.toFixed(3)}` : "–";
};
const line = (name: string, xs: number[], now: number) => console.log(`${name.padEnd(22)} n=${String(xs.length).padStart(4)}  median ${median(xs).toFixed(3)}  IQR ${iqr(xs)}  now ${now}`);

const cones = rows.filter((r) => r.form === undefined || r.form === "cone");
line("cutout / cone", rows.filter((r) => r.cone).map((r) => r.cutout / r.cone!), ESTIMATE.cutoutPerCone);
line("(frame − 12) / cutout", rows.filter((r) => r.frame).map((r) => (r.frame! - ESTIMATE.frameB) / r.cutout), ESTIMATE.frameA);
line("(flange − 4) / cutout", rows.filter((r) => r.flange).map((r) => (r.flange! - ESTIMATE.flangeA) / r.cutout), ESTIMATE.flangeB);
line("(depth − 10) / cutout", cones.filter((r) => r.depth).map((r) => (r.depth! - ESTIMATE.depthB) / r.cutout), ESTIMATE.depthA);
line("magnet / cutout", rows.filter((r) => r.magnet).map((r) => r.magnet! / r.cutout), ESTIMATE.magnetPerCutout);
line("magnet height / depth", rows.filter((r) => r.magnetH && r.depth).map((r) => r.magnetH! / r.depth!), ESTIMATE.magnetPerDepth);
