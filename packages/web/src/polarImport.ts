/**
 * A polar set (or a maker's few off-axis files) as loaded: each response file's plane and angle
 * read from its name (VituixCAD's "hor 30", or a name ending in the angle), for the user to check
 * before it goes into the way's source.
 */
import { parseCurve, polarFromName, type Curve } from "@sbg/engine";
import { fileId } from "./fileStore.ts";
import { MAX_POLAR_FILES } from "./speaker.ts";

export interface PolarRow {
  id: string;
  name: string;
  text: string;
  curve: Curve;
  plane: "hor" | "ver" | null;
  deg: number | null;
}

/** Response files → rows (unreadable files and impedance files go to `skipped`, with why). */
export async function polarRows(files: { name: string; text: string }[], defaultPlane: "hor" | null): Promise<{ rows: PolarRow[]; skipped: string[] }> {
  const rows: PolarRow[] = [];
  const skipped: string[] = [];
  for (const f of files.slice(0, MAX_POLAR_FILES + 8)) {
    if (/\.zma$/i.test(f.name)) {
      skipped.push(`${f.name}: an impedance file`);
      continue;
    }
    let curve: Curve;
    try {
      curve = parseCurve(f.text, "spl", 10, { phase: true });
    } catch (e) {
      skipped.push(`${f.name}: ${(e as Error).message}`);
      continue;
    }
    const g = polarFromName(f.name);
    rows.push({ id: await fileId(f.text), name: f.name, text: f.text, curve, plane: g.plane ?? defaultPlane, deg: g.deg });
  }
  return { rows, skipped };
}

/** Rows ready to load: every row has a plane and an angle, and no two share both. */
export function rowsReady(rows: readonly PolarRow[]): { ok: boolean; missing: number; duplicate: number } {
  const seen = new Set<string>();
  let missing = 0;
  let duplicate = 0;
  for (const r of rows) {
    if (r.plane === null || r.deg === null) {
      missing++;
      continue;
    }
    const k = `${r.plane} ${Math.round(r.deg)}`;
    if (seen.has(k)) duplicate++;
    seen.add(k);
  }
  return { ok: rows.length > 0 && missing === 0 && duplicate === 0 && rows.length <= MAX_POLAR_FILES, missing, duplicate };
}
